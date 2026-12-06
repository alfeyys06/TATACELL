import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import zlib from 'node:zlib';
import {
  buildDeterministicBonId,
  computeReconciliationDiff,
  computeTransactionAccounting,
  findPotentialDuplicateTransaction,
  getTransactionDelta,
  getTransactionFlowWarning,
  inferDefaultFlow,
  recomputeRingkasanFromLists,
} from '../src/utils/transactionMath.js';
import { formatErrorForUser, mapError } from '../src/utils/errorMapper.js';
import {
  classifySupabaseError,
  getEnvDiagnostics,
  validateBonPaymentAmount,
} from '../src/services/api.js';
import {
  createRememberMeStorage,
  getRememberMePreference,
  REMEMBER_ME_KEY,
  setRememberMePreference,
} from '../src/services/supabaseClient.js';
import { parseTataCellWorkbook } from '../src/utils/xlsxParser.js';
import { parseAndValidateImport, parseCsvText } from '../src/utils/csv.js';
import {
  applyOptimisticMutation,
  dedupeSnapshot,
  extractPendingEntityIds,
  partitionBatchSyncResults,
  resolveSyncQueueUpsert,
} from '../src/db/localDb.js';
import { createEmptySnapshot } from '../src/utils/schema.js';
import {
  buildWhatsappUrl,
  computeDailyClosingBalances,
  formatRupiah,
} from '../src/utils/format.js';
import {
  buildLocalTimestamp,
  extractMonthKeys,
  extractTime,
  extractTimeHHMM,
  formatDateHeaderID,
  formatMonthLabelID,
  getDueDateStatus,
  getNowTimestamp,
  getTodayDateKey,
  isDateKeyInRange,
  matchesMonthFilter,
  toDateKey,
  toMonthKey,
} from '../src/utils/dateUtils.js';

// WHY: Pin WIB so ISO-UTC conversion assertions are deterministic on any CI machine.
process.env.TZ = 'Asia/Jakarta';

test('parseCsvText handles UTF-8 BOM, quoted commas, and escaped quotes', () => {
  const raw = '\uFEFFNAMA,CATATAN\r\n"Budi, S.","Bayar ""lunas"" cepat"\r\nAni,Biasa';
  const rows = parseCsvText(raw);
  assert.equal(rows.length, 3);
  assert.deepEqual(rows[1], ['Budi, S.', 'Bayar "lunas" cepat']);
  assert.deepEqual(rows[2], ['Ani', 'Biasa']);
});

test('parseAndValidateImport separates valid rows and validation errors', () => {
  const csv = [
    'NAMA_LAYANAN,NAMA_SUMBER,NAMA_PELANGGAN,NOMINAL_PRODUK,FEE_CASH,STATUS_BAYAR',
    'Pulsa,Orderkuota,Budi,50000,2000,LUNAS',
    'Pulsa,Orderkuota,,50000,2000,BON',
    'PLN Token,Orderkuota,Ani,0,2000,LUNAS',
  ].join('\n');

  const res = parseAndValidateImport({
    targetSheet: 'TRANSAKSI',
    fileName: 'import.csv',
    fileText: csv,
  });

  assert.equal(res.totalRows, 3);
  assert.equal(res.validRows.length, 1);
  assert.equal(res.errors.length, 2);
  assert.equal(res.errors[0].row, 3);
  assert.equal(res.errors[1].row, 4);
});

test('applyOptimisticMutation updates Cash, Saldo, Fee, and Bon KPIs accurately', () => {
  let snap = createEmptySnapshot();

  // 1. Add initial cash modal
  snap = applyOptimisticMutation(snap, 'add_mutasi', {
    id_mutasi: 'MTS-1',
    timestamp: '2026-11-30T08:00:00Z',
    jenis_aset: 'CASH',
    kategori_mutasi: 'MODAL_AWAL',
    nominal_mutasi: 1000000,
    keterangan: 'Modal Laci',
  });
  assert.equal(snap.ringkasan['SALDO CASH SAAT INI'], 1000000);

  // 2. Add LUNAS transaction (Principal Cash +50000, Saldo -50000, Fee Cash +2000 -> total Cash +52000)
  snap = applyOptimisticMutation(snap, 'add_transaksi', {
    id_transaksi: 'TRX-1',
    timestamp: '2026-11-30 09:00:00',
    nama_layanan: 'Pulsa',
    nama_sumber: 'Orderkuota',
    nama_pelanggan: 'Umum',
    nominal_produk: 50000,
    arah_mutasi: 'KELUAR_SALDO',
    mutasi_cash: 50000,
    mutasi_saldo: -50000,
    fee_cash: 2000,
    fee_saldo: 0,
    status_bayar: 'LUNAS',
  });

  assert.equal(snap.ringkasan['SALDO CASH SAAT INI'], 1052000);
  assert.equal(snap.ringkasan['SALDO DIGITAL SAAT INI'], -50000);
  assert.equal(snap.ringkasan['TOTAL PENDAPATAN FEE'], 2000);
  assert.equal(snap.ringkasan['JUMLAH TRANSAKSI'], 1);

  // 3. Add BON transaction + pay partial BON
  snap = applyOptimisticMutation(snap, 'add_transaksi', {
    id_transaksi: 'TRX-2',
    timestamp: '2026-11-30 10:00:00',
    nama_layanan: 'PLN Token',
    nama_sumber: 'Orderkuota',
    nama_pelanggan: 'Pak Joko',
    nominal_produk: 100000,
    arah_mutasi: 'KELUAR_SALDO',
    mutasi_cash: 0,
    mutasi_saldo: -100000,
    fee_cash: 0,
    fee_saldo: 0,
    status_bayar: 'BON',
    nominal_tagihan: 102500,
  });

  assert.equal(snap.ringkasan['TOTAL PIUTANG TERSISA'], 102500);
  assert.equal(snap.bon.length, 1);

  snap = applyOptimisticMutation(snap, 'pay_bon', {
    id_pembayaran: 'PAY-1',
    id_bon: snap.bon[0].ID_BON,
    timestamp: '2026-11-30T11:00:00Z',
    nominal_bayar: 50000,
    metode_bayar: 'CASH',
  });

  assert.equal(snap.ringkasan['TOTAL PIUTANG TERSISA'], 52500);
  assert.equal(snap.ringkasan['SALDO CASH SAAT INI'], 1102000);
  assert.equal(snap.bon[0].STATUS_BON, 'SEBAGIAN');
});

test('applyOptimisticMutation add_bon computes sisa, status, and total piutang', () => {
  let snap = createEmptySnapshot();

  // Manual bon without DP
  snap = applyOptimisticMutation(snap, 'add_bon', {
    id_bon: 'BON-M1',
    nama_pelanggan: 'Mb. Tias',
    nomor_telepon: '08123456789',
    id_transaksi: '',
    tanggal_bon: '2026-11-25',
    jatuh_tempo: '2026-11-29',
    nominal_tagihan: 75000,
    total_dibayar: 0,
    catatan: 'Piutang lama',
  });

  assert.equal(snap.bon.length, 1);
  assert.equal(snap.bon[0].SISA_TAGIHAN, 75000);
  assert.equal(snap.bon[0].STATUS_BON, 'BELUM_LUNAS');
  assert.equal(snap.ringkasan['TOTAL PIUTANG TERSISA'], 75000);

  // Manual bon with partial DP
  snap = applyOptimisticMutation(snap, 'add_bon', {
    id_bon: 'BON-M2',
    nama_pelanggan: 'Pak Sokhib',
    nomor_telepon: '',
    id_transaksi: 'TRX-OLD',
    tanggal_bon: '2026-11-28',
    jatuh_tempo: '',
    nominal_tagihan: 100000,
    total_dibayar: 40000,
    catatan: 'DP 40rb',
  });

  assert.equal(snap.bon.length, 2);
  assert.equal(snap.bon[0].SISA_TAGIHAN, 60000);
  assert.equal(snap.bon[0].STATUS_BON, 'SEBAGIAN');
  assert.equal(snap.ringkasan['TOTAL PIUTANG TERSISA'], 135000);
});

test('date helpers, due date badge, and WhatsApp URL normalization work properly', () => {
  assert.equal(toDateKey('2026-11-25 14:30:00'), '2026-11-25');
  assert.equal(isDateKeyInRange('2026-11-25', { from: '2026-11-20', to: '2026-11-30' }), true);
  assert.equal(isDateKeyInRange('2026-11-19', { from: '2026-11-20', to: '2026-11-30' }), false);

  const overdue = getDueDateStatus('2020-01-01', 'BELUM_LUNAS');
  assert.equal(overdue?.tone, 'danger');
  assert.equal(overdue?.label, 'Lewat Jatuh Tempo');

  const todayDue = getDueDateStatus(getTodayDateKey(), 'SEBAGIAN');
  assert.equal(todayDue?.tone, 'warning');
  assert.equal(getDueDateStatus('2020-01-01', 'LUNAS'), null);

  const url = buildWhatsappUrl('0812-3456-7890', 'Halo Kak');
  assert.equal(url, 'https://wa.me/6281234567890?text=Halo%20Kak');
});

test('applyOptimisticMutation bulk_soft_delete supports selected ids and all on BON', () => {
  let snap = createEmptySnapshot();
  snap = applyOptimisticMutation(snap, 'add_bon', {
    id_bon: 'BON-1',
    nama_pelanggan: 'Ayu',
    tanggal_bon: '2026-11-28',
    nominal_tagihan: 50000,
    total_dibayar: 0,
  });
  snap = applyOptimisticMutation(snap, 'add_bon', {
    id_bon: 'BON-2',
    nama_pelanggan: 'Budi',
    tanggal_bon: '2026-11-29',
    nominal_tagihan: 30000,
    total_dibayar: 0,
  });
  snap = applyOptimisticMutation(snap, 'add_bon', {
    id_bon: 'BON-3',
    nama_pelanggan: 'Citra',
    tanggal_bon: '2026-11-30',
    nominal_tagihan: 20000,
    total_dibayar: 0,
  });

  snap = applyOptimisticMutation(snap, 'bulk_soft_delete', {
    sheet: 'BON',
    ids: ['BON-1', 'BON-3'],
  });
  assert.deepEqual(
    snap.bon.map((b) => b.ID_BON),
    ['BON-2']
  );
  assert.equal(snap.ringkasan['TOTAL PIUTANG TERSISA'], 30000);

  snap = applyOptimisticMutation(snap, 'bulk_soft_delete', {
    sheet: 'BON',
    all: true,
  });
  assert.equal(snap.bon.length, 0);
  assert.equal(snap.ringkasan['TOTAL PIUTANG TERSISA'], 0);
});

test('applyOptimisticMutation reset_all_data clears operational sheets and respects includeNomor', () => {
  let snap = createEmptySnapshot();
  snap.master = [
    { JENIS_MASTER: 'LAYANAN', NAMA_ITEM: 'Pulsa 10K' },
    { JENIS_MASTER: 'SUMBER_SALDO', NAMA_ITEM: 'Digipos' },
  ];
  snap = applyOptimisticMutation(snap, 'add_transaksi', {
    id_transaksi: 'TRX-R1',
    timestamp: '2026-11-30 09:00:00',
    nama_layanan: 'Pulsa 10K',
    nama_sumber: 'Digipos',
    nominal_produk: 10000,
    arah_mutasi: 'KELUAR_SALDO',
    mutasi_cash: 10000,
    mutasi_saldo: -10000,
    fee_cash: 2000,
    fee_saldo: 0,
    status_bayar: 'LUNAS',
  });
  snap = applyOptimisticMutation(snap, 'add_bon', {
    id_bon: 'BON-R1',
    nama_pelanggan: 'Deni',
    tanggal_bon: '2026-11-30',
    nominal_tagihan: 25000,
    total_dibayar: 0,
  });
  snap = applyOptimisticMutation(snap, 'save_nomor', {
    id_nomor: 'NOM-1',
    nama_pemilik: 'Deni',
    jenis_nomor: 'HP / Pulsa',
    nomor_tujuan: '081234567890',
  });

  // Reset without clearing DATA_NOMOR
  const keepNomorSnap = applyOptimisticMutation(snap, 'reset_all_data', { includeNomor: false });
  assert.equal(keepNomorSnap.transaksi.length, 0);
  assert.equal(keepNomorSnap.mutasi_kas.length, 0);
  assert.equal(keepNomorSnap.bon.length, 0);
  assert.equal(keepNomorSnap.pembayaran_bon.length, 0);
  assert.equal(keepNomorSnap.data_nomor.length, 1);
  assert.equal(keepNomorSnap.master.length, 2);
  assert.equal(keepNomorSnap.ringkasan['SALDO CASH SAAT INI'], 0);
  assert.equal(keepNomorSnap.ringkasan['SALDO DIGITAL SAAT INI'], 0);
  assert.equal(keepNomorSnap.ringkasan['TOTAL PIUTANG TERSISA'], 0);
  assert.equal(keepNomorSnap.ringkasan['JUMLAH TRANSAKSI'], 0);

  // Reset including DATA_NOMOR
  const clearAllSnap = applyOptimisticMutation(snap, 'reset_all_data', { includeNomor: true });
  assert.equal(clearAllSnap.data_nomor.length, 0);
  assert.equal(clearAllSnap.master.length, 2);
});

test('computeDailyClosingBalances accumulates chronological Cash & Saldo with fees and ignores deleted rows', () => {
  const mutasi = [
    { TIMESTAMP: '2026-11-28 08:00:00', JENIS_ASET: 'CASH', NOMINAL_MUTASI: 1000000, DIHAPUS: 'TIDAK' },
    { TIMESTAMP: '2026-11-28 08:05:00', JENIS_ASET: 'SALDO', NOMINAL_MUTASI: 500000, DIHAPUS: 'TIDAK' },
    { TIMESTAMP: '2026-11-29 19:00:00', JENIS_ASET: 'CASH', NOMINAL_MUTASI: -25000, DIHAPUS: 'TIDAK' },
    { TIMESTAMP: '2026-11-29 19:10:00', JENIS_ASET: 'CASH', NOMINAL_MUTASI: -999999, DIHAPUS: 'YA' },
  ];

  // Deliberately unsorted descending as returned by UI list
  const transaksi = [
    {
      TIMESTAMP: '2026-11-30 10:00:00',
      MUTASI_CASH: 50000,
      MUTASI_SALDO: -50000,
      FEE_CASH: 2000,
      FEE_SALDO: 0,
      DIHAPUS: 'TIDAK',
    },
    {
      TIMESTAMP: '2026-11-29 14:00:00',
      MUTASI_CASH: 100000,
      MUTASI_SALDO: -100000,
      FEE_CASH: 2500,
      FEE_SALDO: 500,
      DIHAPUS: 'TIDAK',
    },
    {
      TIMESTAMP: '2026-11-29 15:00:00',
      MUTASI_CASH: 500000,
      MUTASI_SALDO: -500000,
      FEE_CASH: 5000,
      FEE_SALDO: 0,
      DIHAPUS: 'YA',
    },
  ];

  const map = computeDailyClosingBalances({
    transaksi,
    mutasi_kas: mutasi,
    ringkasan: {
      'SALDO CASH SAAT INI': 1129500,
      'SALDO DIGITAL SAAT INI': 350500,
    },
  });

  // Day 1 (2026-11-28): mutasi modal awal only
  assert.deepEqual(map.get('2026-11-28'), { cashAkhir: 1000000, saldoAkhir: 500000 });

  // Day 2 (2026-11-29): +100000 +2500 -25000 cash = 1077500; -100000 +500 saldo = 400500
  assert.deepEqual(map.get('2026-11-29'), { cashAkhir: 1077500, saldoAkhir: 400500 });

  // Day 3 (2026-11-30): +50000 +2000 cash = 1129500; -50000 +0 saldo = 350500
  assert.deepEqual(map.get('2026-11-30'), { cashAkhir: 1129500, saldoAkhir: 350500 });
});

test('computeDailyClosingBalances handles BAYAR BON-only date without Rp 0 fallback or double-count', () => {
  // Scenario: 2026-11-21 has ONLY 1 BAYAR BON (+105000 CASH), followed by 2026-11-22 TRX (+52000 CASH, -50000 SALDO)
  const map = computeDailyClosingBalances({
    transaksi: [
      {
        TIMESTAMP: '2026-11-22 10:00:00',
        MUTASI_CASH: 50000,
        MUTASI_SALDO: -50000,
        FEE_CASH: 2000,
        FEE_SALDO: 0,
        DIHAPUS: 'TIDAK',
      },
    ],
    mutasi_kas: [
      {
        ID_MUTASI: 'MTS-PAY-21',
        TIMESTAMP: '2026-11-21 15:30:00',
        JENIS_ASET: 'CASH',
        KATEGORI_MUTASI: 'PEMBAYARAN_BON',
        NOMINAL_MUTASI: 105000,
        REFERENSI_ID: 'PAY-21',
        DIHAPUS: 'TIDAK',
      },
    ],
    pembayaran_bon: [
      {
        ID_PEMBAYARAN: 'PAY-21',
        ID_BON: 'BON-1',
        TIMESTAMP: '2026-11-21 15:30:00',
        NOMINAL_BAYAR: 105000,
        METODE_BAYAR: 'CASH',
        DIHAPUS: 'TIDAK',
      },
    ],
    ringkasan: {
      'SALDO CASH SAAT INI': 657000,
      'SALDO DIGITAL SAAT INI': 450000,
    },
  });

  // 2026-11-22 end-of-day matches current ringkasan
  assert.deepEqual(map.get('2026-11-22'), { cashAkhir: 657000, saldoAkhir: 450000 });
  // 2026-11-21 backward-anchored: 657000 - 52000 = 605000 (no double-count of PAY-21), 450000 - (-50000) = 500000
  assert.deepEqual(map.get('2026-11-21'), { cashAkhir: 605000, saldoAkhir: 500000 });
});

test('applyOptimisticMutation supports update actions and rollback on PEMBAYARAN_BON delete', () => {
  let snap = createEmptySnapshot();

  // Seed bon + 2 payments
  snap = applyOptimisticMutation(snap, 'add_bon', {
    id_bon: 'BON-E1',
    nama_pelanggan: 'Siti',
    tanggal_bon: '2026-11-29',
    nominal_tagihan: 100000,
    total_dibayar: 0,
  });
  snap = applyOptimisticMutation(snap, 'pay_bon', {
    id_pembayaran: 'PAY-E1',
    id_bon: 'BON-E1',
    timestamp: '2026-11-30 09:00:00',
    nominal_bayar: 40000,
    metode_bayar: 'CASH',
    catatan: 'Cicilan 1',
  });
  snap = applyOptimisticMutation(snap, 'pay_bon', {
    id_pembayaran: 'PAY-E2',
    id_bon: 'BON-E1',
    timestamp: '2026-11-30 10:00:00',
    nominal_bayar: 60000,
    metode_bayar: 'SALDO',
    catatan: 'Pelunasan',
  });
  assert.equal(snap.bon[0].STATUS_BON, 'LUNAS');
  assert.equal(snap.ringkasan['SALDO CASH SAAT INI'], 40000);
  assert.equal(snap.ringkasan['SALDO DIGITAL SAAT INI'], 60000);
  assert.equal(snap.ringkasan['TOTAL PIUTANG TERSISA'], 0);

  // Edit payment PAY-E2 from 60000 SALDO -> 30000 CASH
  snap = applyOptimisticMutation(snap, 'update_pay_bon', {
    id_pembayaran: 'PAY-E2',
    timestamp: '2026-11-30 10:15:00',
    nominal_bayar: 30000,
    metode_bayar: 'CASH',
    catatan: 'Revisi pelunasan',
  });
  assert.equal(snap.bon[0].TOTAL_DIBAYAR, 70000);
  assert.equal(snap.bon[0].SISA_TAGIHAN, 30000);
  assert.equal(snap.bon[0].STATUS_BON, 'SEBAGIAN');
  assert.equal(snap.ringkasan['SALDO CASH SAAT INI'], 70000);
  assert.equal(snap.ringkasan['SALDO DIGITAL SAAT INI'], 0);

  // Rollback soft_delete PEMBAYARAN_BON PAY-E1 (40000)
  snap = applyOptimisticMutation(snap, 'soft_delete', {
    sheet: 'PEMBAYARAN_BON',
    id: 'PAY-E1',
  });
  assert.equal(snap.pembayaran_bon.length, 1);
  assert.equal(snap.mutasi_kas.length, 1);
  assert.equal(snap.bon[0].TOTAL_DIBAYAR, 30000);
  assert.equal(snap.bon[0].SISA_TAGIHAN, 70000);
  assert.equal(snap.bon[0].STATUS_BON, 'SEBAGIAN');
  assert.equal(snap.ringkasan['SALDO CASH SAAT INI'], 30000);
  assert.equal(snap.ringkasan['TOTAL PIUTANG TERSISA'], 70000);

  // Edit bon nominal_tagihan -> updates sisa & status
  snap = applyOptimisticMutation(snap, 'update_bon', {
    id_bon: 'BON-E1',
    nama_pelanggan: 'Siti Aminah',
    nomor_telepon: '0812345',
    tanggal_bon: '2026-11-29',
    jatuh_tempo: '2026-12-05',
    nominal_tagihan: 80000,
    catatan: 'Revisi tagihan',
  });
  assert.equal(snap.bon[0].NAMA_PELANGGAN, 'Siti Aminah');
  assert.equal(snap.bon[0].SISA_TAGIHAN, 50000);
  assert.equal(snap.ringkasan['TOTAL PIUTANG TERSISA'], 50000);

  // Add + update mutasi & transaksi
  snap = applyOptimisticMutation(snap, 'add_mutasi', {
    id_mutasi: 'MTS-E1',
    timestamp: '2026-11-30 11:00:00',
    jenis_aset: 'CASH',
    kategori_mutasi: 'BIAYA_OPERASIONAL',
    nominal_mutasi: -10000,
    keterangan: 'Kertas struk',
  });
  snap = applyOptimisticMutation(snap, 'update_mutasi', {
    id_mutasi: 'MTS-E1',
    timestamp: '2026-11-30 11:05:00',
    jenis_aset: 'SALDO',
    kategori_mutasi: 'ADMIN_BANK',
    nominal_mutasi: -5000,
    keterangan: 'Admin bank',
  });
  assert.equal(snap.ringkasan['SALDO CASH SAAT INI'], 30000);
  assert.equal(snap.ringkasan['SALDO DIGITAL SAAT INI'], -5000);

  snap = applyOptimisticMutation(snap, 'add_transaksi', {
    id_transaksi: 'TRX-E1',
    timestamp: '2026-11-30 12:00:00',
    nama_layanan: 'Pulsa',
    nama_sumber: 'Orderkuota',
    nominal_produk: 10000,
    arah_mutasi: 'KELUAR_SALDO',
    mutasi_cash: 10000,
    mutasi_saldo: -10000,
    fee_cash: 2000,
    fee_saldo: 0,
    status_bayar: 'LUNAS',
  });
  snap = applyOptimisticMutation(snap, 'update_transaksi', {
    id_transaksi: 'TRX-E1',
    timestamp: '2026-11-30 12:10:00',
    nama_layanan: 'PLN Token',
    nama_sumber: 'Orderkuota',
    nama_pelanggan: 'Umum',
    nominal_produk: 20000,
    arah_mutasi: 'KELUAR_SALDO',
    mutasi_cash: 20000,
    mutasi_saldo: -20000,
    fee_cash: 3000,
    fee_saldo: 0,
    status_bayar: 'LUNAS',
  });
  assert.equal(snap.transaksi[0].NAMA_LAYANAN, 'PLN Token');
  assert.equal(snap.ringkasan['TOTAL PENDAPATAN FEE'], 3000);
  assert.equal(snap.ringkasan['SALDO CASH SAAT INI'], 53000);
  assert.equal(snap.ringkasan['SALDO DIGITAL SAAT INI'], -25000);
});

test('soft_delete TRANSAKSI cancels linked BON and formatRupiah guards NaN/null values', () => {
  assert.equal(formatRupiah(Number.NaN), 'Rp 0');
  assert.equal(formatRupiah(Infinity), 'Rp 0');
  assert.equal(formatRupiah(null), 'Rp 0');
  assert.equal(formatRupiah(undefined), 'Rp 0');

  let snap = createEmptySnapshot();
  snap = applyOptimisticMutation(snap, 'add_transaksi', {
    id_transaksi: 'TRX-BON-CANCEL',
    timestamp: '2026-11-30 13:00:00',
    nama_layanan: 'Paket Data',
    nama_sumber: 'Orderkuota',
    nama_pelanggan: 'Rina',
    nominal_produk: 50000,
    arah_mutasi: 'KELUAR_SALDO',
    mutasi_cash: 0,
    mutasi_saldo: -50000,
    fee_cash: 0,
    fee_saldo: 0,
    status_bayar: 'BON',
    nominal_tagihan: 52000,
  });
  assert.equal(snap.transaksi.length, 1);
  assert.equal(snap.bon.length, 1);
  assert.equal(snap.ringkasan['TOTAL PIUTANG TERSISA'], 52000);
  assert.equal(snap.ringkasan['SALDO DIGITAL SAAT INI'], -50000);

  snap = applyOptimisticMutation(snap, 'soft_delete', {
    sheet: 'TRANSAKSI',
    id: 'TRX-BON-CANCEL',
  });
  assert.equal(snap.transaksi.length, 0);
  assert.equal(snap.bon.length, 0);
  assert.equal(snap.ringkasan['TOTAL PIUTANG TERSISA'], 0);
  assert.equal(snap.ringkasan['SALDO DIGITAL SAAT INI'], 0);
  assert.equal(snap.ringkasan['TOTAL PENDAPATAN FEE'], 0);
});

test('dual-mode reset_all_data respects keepPengeluaranKas: false vs true', () => {
  let snap = createEmptySnapshot();
  snap = applyOptimisticMutation(snap, 'add_mutasi', {
    id_mutasi: 'MTS-MODAL',
    timestamp: '2026-11-30 08:00:00',
    jenis_aset: 'CASH',
    kategori_mutasi: 'MODAL_AWAL',
    nominal_mutasi: 1000000,
    keterangan: 'Modal awal',
  });
  snap = applyOptimisticMutation(snap, 'add_mutasi', {
    id_mutasi: 'MTS-STARTUP',
    timestamp: '2026-11-30 08:15:00',
    jenis_aset: 'CASH',
    kategori_mutasi: 'PENGELUARAN_STARTUP',
    nominal_mutasi: -250000,
    keterangan: 'Etalase & banner',
  });
  snap = applyOptimisticMutation(snap, 'add_mutasi', {
    id_mutasi: 'MTS-OPS',
    timestamp: '2026-11-30 09:00:00',
    jenis_aset: 'SALDO',
    kategori_mutasi: 'ADMIN_BANK',
    nominal_mutasi: -5000,
    keterangan: 'Admin transfer',
  });
  snap = applyOptimisticMutation(snap, 'add_transaksi', {
    id_transaksi: 'TRX-D1',
    timestamp: '2026-11-30 10:00:00',
    nama_layanan: 'Pulsa',
    nama_sumber: 'Orderkuota',
    nominal_produk: 10000,
    arah_mutasi: 'KELUAR_SALDO',
    mutasi_cash: 10000,
    mutasi_saldo: -10000,
    fee_cash: 2000,
    fee_saldo: 0,
    status_bayar: 'LUNAS',
  });

  // Mode 1: keepPengeluaranKas = false -> everything zeroed
  const fullReset = applyOptimisticMutation(snap, 'reset_all_data', {
    includeNomor: false,
    keepPengeluaranKas: false,
  });
  assert.equal(fullReset.mutasi_kas.length, 0);
  assert.equal(fullReset.transaksi.length, 0);
  assert.equal(fullReset.ringkasan['SALDO CASH SAAT INI'], 0);
  assert.equal(fullReset.ringkasan['SALDO DIGITAL SAAT INI'], 0);

  // Mode 2: keepPengeluaranKas = true -> retains negative expenses & PENGELUARAN_STARTUP only
  const keepExpenseReset = applyOptimisticMutation(snap, 'reset_all_data', {
    includeNomor: false,
    keepPengeluaranKas: true,
  });
  assert.deepEqual(
    keepExpenseReset.mutasi_kas.map((m) => m.ID_MUTASI).sort(),
    ['MTS-OPS', 'MTS-STARTUP'],
  );
  assert.equal(keepExpenseReset.transaksi.length, 0);
  assert.equal(keepExpenseReset.ringkasan['SALDO CASH SAAT INI'], -250000);
  assert.equal(keepExpenseReset.ringkasan['SALDO DIGITAL SAAT INI'], -5000);
});

test('cascade delete BON clears linked pembayaran_bon and mutasi_kas, and partitionBatchSyncResults handles batch outcomes', () => {
  let snap = createEmptySnapshot();
  snap = applyOptimisticMutation(snap, 'add_bon', {
    id_bon: 'BON-C1',
    nama_pelanggan: 'Hasan',
    tanggal_bon: '2026-11-29',
    nominal_tagihan: 80000,
    total_dibayar: 0,
  });
  snap = applyOptimisticMutation(snap, 'pay_bon', {
    id_pembayaran: 'PAY-C1',
    id_bon: 'BON-C1',
    timestamp: '2026-11-30 09:00:00',
    nominal_bayar: 30000,
    metode_bayar: 'CASH',
    catatan: 'Cicilan',
  });
  assert.equal(snap.bon.length, 1);
  assert.equal(snap.pembayaran_bon.length, 1);
  assert.equal(snap.mutasi_kas.length, 1);
  assert.equal(snap.ringkasan['SALDO CASH SAAT INI'], 30000);
  assert.equal(snap.ringkasan['TOTAL PIUTANG TERSISA'], 50000);

  // Cascade delete single BON
  snap = applyOptimisticMutation(snap, 'soft_delete', {
    sheet: 'BON',
    id: 'BON-C1',
  });
  assert.equal(snap.bon.length, 0);
  assert.equal(snap.pembayaran_bon.length, 0);
  assert.equal(snap.mutasi_kas.length, 0);
  assert.equal(snap.ringkasan['SALDO CASH SAAT INI'], 0);
  assert.equal(snap.ringkasan['TOTAL PIUTANG TERSISA'], 0);

  // Batch queue result partitioning
  const queueTargets = [
    { id: 101, action: 'add_transaksi' },
    { id: 102, action: 'pay_bon' },
    { id: 103, action: 'add_mutasi' },
  ];
  const batchResults = [
    { ok: true },
    { ok: false, error: 'Nominal melebihi sisa tagihan' },
    { ok: true },
  ];
  const partitioned = partitionBatchSyncResults(queueTargets, batchResults);
  assert.deepEqual(partitioned.succeededIds, [101, 103]);
  assert.deepEqual(partitioned.failedItems, [
    { id: 102, error: 'Nominal melebihi sisa tagihan' },
  ]);
});

test('applyOptimisticMutation purge_all_bon wipes bon, pembayaran_bon, orphan PAY- mutasi, and BON transaksi while keeping LUNAS and StartUp', () => {
  let snap = createEmptySnapshot();

  // Keep: Modal Awal + StartUp expense + LUNAS transaction
  snap = applyOptimisticMutation(snap, 'add_mutasi', {
    id_mutasi: 'MTS-MODAL',
    timestamp: '2026-11-20 08:00:00',
    jenis_aset: 'CASH',
    kategori_mutasi: 'MODAL_AWAL',
    nominal_mutasi: 1000000,
    keterangan: 'Modal Awal',
  });
  snap = applyOptimisticMutation(snap, 'add_mutasi', {
    id_mutasi: 'MTS-STARTUP',
    timestamp: '2026-11-20 08:30:00',
    jenis_aset: 'CASH',
    kategori_mutasi: 'PENGELUARAN_STARTUP',
    nominal_mutasi: -200000,
    keterangan: 'Banner',
  });
  snap = applyOptimisticMutation(snap, 'add_transaksi', {
    id_transaksi: 'TRX-LUNAS',
    timestamp: '2026-11-21 09:00:00',
    nama_layanan: 'Pulsa',
    nama_sumber: 'Orderkuota',
    nominal_produk: 50000,
    arah_mutasi: 'KELUAR_SALDO',
    mutasi_cash: 50000,
    mutasi_saldo: -50000,
    fee_cash: 2000,
    fee_saldo: 0,
    status_bayar: 'LUNAS',
  });

  // Remove: BON transaction + payment + orphan PAY- mutasi_kas
  snap = applyOptimisticMutation(snap, 'add_transaksi', {
    id_transaksi: 'TRX-BON1',
    timestamp: '2026-11-21 10:00:00',
    nama_layanan: 'PLN Token',
    nama_sumber: 'Orderkuota',
    nama_pelanggan: 'Agus',
    nominal_produk: 100000,
    arah_mutasi: 'KELUAR_SALDO',
    mutasi_cash: 0,
    mutasi_saldo: -100000,
    fee_cash: 0,
    fee_saldo: 0,
    status_bayar: 'BON',
    nominal_tagihan: 103000,
  });
  snap = applyOptimisticMutation(snap, 'pay_bon', {
    id_pembayaran: 'PAY-BON1',
    id_bon: snap.bon[0].ID_BON,
    timestamp: '2026-11-21 12:00:00',
    nominal_bayar: 103000,
    metode_bayar: 'CASH',
    catatan: 'Lunas',
  });
  snap = applyOptimisticMutation(snap, 'add_mutasi', {
    id_mutasi: 'MTS-ORPHAN',
    timestamp: '2026-11-21 13:00:00',
    jenis_aset: 'SALDO',
    kategori_mutasi: 'LAINNYA',
    nominal_mutasi: 25000,
    keterangan: 'Orphan payment ref',
    referensi_id: 'PAY-9999',
  });

  const purged = applyOptimisticMutation(snap, 'purge_all_bon', {});
  assert.equal(purged.bon.length, 0);
  assert.equal(purged.pembayaran_bon.length, 0);
  assert.deepEqual(
    purged.mutasi_kas.map((m) => m.ID_MUTASI).sort(),
    ['MTS-MODAL', 'MTS-STARTUP'],
  );
  assert.deepEqual(
    purged.transaksi.map((t) => t.ID_TRANSAKSI),
    ['TRX-LUNAS'],
  );
  assert.equal(purged.ringkasan['SALDO CASH SAAT INI'], 852000);
  assert.equal(purged.ringkasan['SALDO DIGITAL SAAT INI'], -50000);
  assert.equal(purged.ringkasan['TOTAL OMZET NOMINAL'], 50000);
  assert.equal(purged.ringkasan['TOTAL PENDAPATAN FEE'], 2000);
  assert.equal(purged.ringkasan['TOTAL PIUTANG TERSISA'], 0);
  assert.equal(purged.ringkasan['JUMLAH TRANSAKSI'], 1);
});

test('Phase 3 Audit: computeTransactionAccounting stores pure principal (zero 2x fee bug) across flows', () => {
  // 1. Real user case: Pulsa 50.000 modal saldo 49.220, fee cash 780 -> Cash +50.000, Saldo -49.220
  const pulsa = computeTransactionAccounting({
    arahMutasi: 'CUSTOM',
    nominalProduk: 50000,
    hasFee: true,
    feeMode: 'CASH',
    feeCashInput: 780,
    feeSaldoInput: 0,
    statusBayar: 'LUNAS',
    customCash: 49220,
    customSaldo: -49220,
  });
  assert.equal(pulsa.mutasiCash, 49220);
  assert.equal(pulsa.mutasiSaldo, -49220);
  assert.equal(pulsa.feeCash, 780);
  assert.equal(pulsa.deltaCash, 50000);
  assert.equal(pulsa.deltaSaldo, -49220);

  // 2. Standard KELUAR_SALDO: nominal 50.000, feeCash 2.000, feeSaldo 500 -> pure principal, fee counted 1x
  const keluar = computeTransactionAccounting({
    arahMutasi: 'KELUAR_SALDO',
    nominalProduk: 50000,
    hasFee: true,
    feeMode: 'BOTH',
    feeCashInput: 2000,
    feeSaldoInput: 500,
    statusBayar: 'LUNAS',
  });
  assert.equal(keluar.mutasiCash, 50000);
  assert.equal(keluar.mutasiSaldo, -50000);
  assert.equal(keluar.deltaCash, 52000);
  assert.equal(keluar.deltaSaldo, -49500);

  // 3. Tarik Tunai (MASUK_SALDO): nominal 100.000, feeCash 5.000 -> Cash -95.000, Saldo +100.000
  const tarik = computeTransactionAccounting({
    arahMutasi: 'MASUK_SALDO',
    nominalProduk: 100000,
    hasFee: true,
    feeMode: 'CASH',
    feeCashInput: 5000,
    feeSaldoInput: 0,
    statusBayar: 'LUNAS',
  });
  assert.equal(tarik.mutasiCash, -100000);
  assert.equal(tarik.mutasiSaldo, 100000);
  assert.equal(tarik.deltaCash, -95000);
  assert.equal(tarik.deltaSaldo, 100000);

  // Verify RINGKASAN contract adds fee exact 1x for both transactions
  const summary = recomputeRingkasanFromLists({
    mutasi_kas: [
      { JENIS_ASET: 'CASH', NOMINAL_MUTASI: 500000, DIHAPUS: 'TIDAK' },
      { JENIS_ASET: 'SALDO', NOMINAL_MUTASI: 500000, DIHAPUS: 'TIDAK' },
    ],
    transaksi: [
      {
        NOMINAL_PRODUK: 50000,
        MUTASI_CASH: keluar.mutasiCash,
        MUTASI_SALDO: keluar.mutasiSaldo,
        FEE_CASH: keluar.feeCash,
        FEE_SALDO: keluar.feeSaldo,
        DIHAPUS: 'TIDAK',
      },
      {
        NOMINAL_PRODUK: 100000,
        MUTASI_CASH: tarik.mutasiCash,
        MUTASI_SALDO: tarik.mutasiSaldo,
        FEE_CASH: tarik.feeCash,
        FEE_SALDO: tarik.feeSaldo,
        DIHAPUS: 'TIDAK',
      },
    ],
    bon: [],
  });
  assert.equal(summary['SALDO CASH SAAT INI'], 500000 + 52000 - 95000);
  assert.equal(summary['SALDO DIGITAL SAAT INI'], 500000 - 49500 + 100000);
  assert.equal(summary['TOTAL PENDAPATAN FEE'], 7500);

  // 4. hasFee: false clears fee inputs even if stale values exist
  const noFee = computeTransactionAccounting({
    arahMutasi: 'KELUAR_SALDO',
    nominalProduk: 25000,
    hasFee: false,
    feeMode: 'BOTH',
    feeCashInput: 2500,
    feeSaldoInput: 500,
    statusBayar: 'LUNAS',
  });
  assert.equal(noFee.feeCash, 0);
  assert.equal(noFee.feeSaldo, 0);
  assert.equal(noFee.deltaCash, 25000);
  assert.equal(noFee.deltaSaldo, -25000);
});

test('Phase 3 Audit: BON enforces zero cash/fee and avoids double-count upon pay_bon', () => {
  const bonAcct = computeTransactionAccounting({
    arahMutasi: 'KELUAR_SALDO',
    nominalProduk: 50000,
    hasFee: true,
    feeMode: 'BOTH',
    feeCashInput: 2000,
    feeSaldoInput: 500,
    statusBayar: 'BON',
  });
  assert.equal(bonAcct.mutasiCash, 0);
  assert.equal(bonAcct.mutasiSaldo, -50000);
  assert.equal(bonAcct.feeCash, 0);
  assert.equal(bonAcct.feeSaldo, 0);
  assert.equal(bonAcct.suggestedTagihan, 52000);

  let snap = createEmptySnapshot();
  snap = applyOptimisticMutation(snap, 'add_mutasi', {
    id_mutasi: 'MTS-0',
    timestamp: '2026-12-01 08:00:00',
    jenis_aset: 'SALDO',
    kategori_mutasi: 'MODAL_AWAL',
    nominal_mutasi: 500000,
    keterangan: 'Modal saldo',
  });
  snap = applyOptimisticMutation(snap, 'add_transaksi', {
    id_transaksi: 'TRX-B1',
    timestamp: '2026-12-01 09:00:00',
    nama_layanan: 'Pulsa 50K',
    nama_sumber: 'Orderkuota',
    nama_pelanggan: 'Budi',
    nominal_produk: 50000,
    arah_mutasi: 'KELUAR_SALDO',
    mutasi_cash: bonAcct.mutasiCash,
    mutasi_saldo: bonAcct.mutasiSaldo,
    fee_cash: bonAcct.feeCash,
    fee_saldo: bonAcct.feeSaldo,
    status_bayar: 'BON',
    nominal_tagihan: bonAcct.suggestedTagihan,
  });

  // Before BON is paid: Cash must remain 0 (no fictitious fee cash!)
  assert.equal(snap.ringkasan['SALDO CASH SAAT INI'], 0);
  assert.equal(snap.ringkasan['SALDO DIGITAL SAAT INI'], 450000);
  assert.equal(snap.ringkasan['TOTAL PIUTANG TERSISA'], 52000);

  // After pay_bon: Cash +52.000 exact 1x, Piutang 0
  snap = applyOptimisticMutation(snap, 'pay_bon', {
    id_pembayaran: 'PAY-B1',
    id_bon: snap.bon[0].ID_BON,
    timestamp: '2026-12-01 12:00:00',
    nominal_bayar: 52000,
    metode_bayar: 'CASH',
    catatan: 'Lunas',
  });
  assert.equal(snap.ringkasan['SALDO CASH SAAT INI'], 52000);
  assert.equal(snap.ringkasan['SALDO DIGITAL SAAT INI'], 450000);
  assert.equal(snap.ringkasan['TOTAL PIUTANG TERSISA'], 0);

  // Edit TRX-B1 from BON -> LUNAS removes linked BON & PAY-B1 cleanly
  snap = applyOptimisticMutation(snap, 'update_transaksi', {
    id_transaksi: 'TRX-B1',
    timestamp: '2026-12-01 09:00:00',
    nama_layanan: 'Pulsa 50K',
    nama_sumber: 'Orderkuota',
    nama_pelanggan: 'Budi',
    nominal_produk: 50000,
    arah_mutasi: 'KELUAR_SALDO',
    mutasi_cash: 50000,
    mutasi_saldo: -50000,
    fee_cash: 2000,
    fee_saldo: 0,
    status_bayar: 'LUNAS',
  });
  assert.equal(snap.bon.length, 0);
  assert.equal(snap.pembayaran_bon.length, 0);
  assert.equal(snap.ringkasan['SALDO CASH SAAT INI'], 52000);
  assert.equal(snap.ringkasan['TOTAL PIUTANG TERSISA'], 0);

  // Closing balance matches RINGKASAN
  const daily = computeDailyClosingBalances(snap);
  assert.deepEqual(daily.get('2026-12-01'), { cashAkhir: 52000, saldoAkhir: 450000 });
  const delta = getTransactionDelta(snap.transaksi[0]);
  assert.equal(delta.deltaCash, 52000);
  assert.equal(delta.deltaSaldo, -50000);
  assert.equal(delta.totalFee, 2000);
});

test('Phase 3 Audit: CSV transaksi defaults enforce pure principal and zero BON fee', () => {
  const csv = [
    'NAMA_LAYANAN,NAMA_SUMBER,NOMINAL_PRODUK,ARAH_MUTASI,FEE_CASH,STATUS_BAYAR,NAMA_PELANGGAN',
    'Pulsa 50K,Orderkuota,50000,KELUAR_SALDO,2000,LUNAS,Umum',
    'Token 100K,Orderkuota,100000,KELUAR_SALDO,3000,BON,Pak Ali',
  ].join('\n');
  const parsed = parseAndValidateImport({
    targetSheet: 'TRANSAKSI',
    fileName: 'import.csv',
    fileText: csv,
  });
  assert.equal(parsed.errors.length, 0);
  // LUNAS row: mutasi_cash must be 50000 (not 52000!)
  assert.equal(parsed.validRows[0].payload.mutasi_cash, 50000);
  assert.equal(parsed.validRows[0].payload.mutasi_saldo, -50000);
  assert.equal(parsed.validRows[0].payload.fee_cash, 2000);
  // BON row: mutasi_cash=0, fee_cash=0, suggested tagihan=103000
  assert.equal(parsed.validRows[1].payload.mutasi_cash, 0);
  assert.equal(parsed.validRows[1].payload.mutasi_saldo, -100000);
  assert.equal(parsed.validRows[1].payload.fee_cash, 0);
  assert.equal(parsed.validRows[1].payload.nominal_tagihan, 103000);
});

test('Supabase Migration: classifySupabaseError handles network, auth JWT, and RLS 42501', () => {
  const net = classifySupabaseError(new TypeError('Failed to fetch'));
  assert.equal(net.isNetworkError, true);
  assert.equal(net.isUnauthorized, false);

  const auth = classifySupabaseError({ message: 'JWT expired', status: 401 });
  assert.equal(auth.isUnauthorized, true);
  assert.equal(auth.isPermissionError, false);

  const rls = classifySupabaseError({
    code: '42501',
    message: 'new row violates row-level security policy',
    status: 403,
  });
  assert.equal(rls.isPermissionError, true);
  assert.equal(rls.isUnauthorized, false);

  const diag = getEnvDiagnostics();
  assert.equal(typeof diag.isConfigured, 'boolean');
  assert.ok(Array.isArray(diag.issues));
});

test('Supabase Migration: parseTataCellWorkbook reads production Excel and matches RINGKASAN 100%', async () => {
  const xlsxPath = path.resolve(process.cwd(), 'TataCell_Production (1).xlsx');
  assert.ok(fs.existsSync(xlsxPath), 'TataCell_Production (1).xlsx harus ada di root');

  const parsed = await parseTataCellWorkbook(fs.readFileSync(xlsxPath), (slice) =>
    zlib.inflateRawSync(slice),
  );
  const { tables, snapshot, expectedRingkasan } = parsed;

  assert.equal(tables.master.length, 25);
  assert.equal(tables.transaksi.length, 262);
  assert.equal(tables.mutasi_kas.length, 16);
  assert.equal(tables.bon.length, 3);
  assert.equal(tables.pembayaran_bon.length, 1);
  assert.equal(tables.data_nomor.length, 4);

  const tsPattern = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;
  for (const row of [...tables.transaksi, ...tables.mutasi_kas, ...tables.pembayaran_bon]) {
    assert.match(row.timestamp, tsPattern);
    assert.ok(!row.timestamp.includes('Z'));
  }

  const computed = recomputeRingkasanFromLists(snapshot);
  assert.equal(computed['SALDO CASH SAAT INI'], expectedRingkasan['SALDO CASH SAAT INI']);
  assert.equal(computed['SALDO DIGITAL SAAT INI'], expectedRingkasan['SALDO DIGITAL SAAT INI']);
  assert.equal(computed['TOTAL OMZET NOMINAL'], expectedRingkasan['TOTAL OMZET NOMINAL']);
  assert.equal(computed['TOTAL FEE CASH'], expectedRingkasan['TOTAL FEE CASH']);
  assert.equal(computed['TOTAL FEE SALDO'], expectedRingkasan['TOTAL FEE SALDO']);
  assert.equal(computed['TOTAL PENDAPATAN FEE'], expectedRingkasan['TOTAL PENDAPATAN FEE']);
  assert.equal(computed['TOTAL PIUTANG TERSISA'], expectedRingkasan['TOTAL PIUTANG TERSISA']);
  assert.equal(computed['JUMLAH TRANSAKSI'], expectedRingkasan['JUMLAH TRANSAKSI']);
});

test('dateUtils: toDateKey never shifts local dates and converts ISO UTC to WIB', () => {
  assert.equal(toDateKey('2026-12-02 00:00:00'), '2026-12-02');
  assert.equal(toDateKey('2026-12-02'), '2026-12-02');
  assert.equal(toDateKey('2026-12-02T06:59:59'), '2026-12-02');
  // 23:30 UTC on 1 Dec = 06:30 WIB on 2 Dec (the classic "mundur 1 hari" trap)
  assert.equal(toDateKey('2026-12-01T23:30:00.000Z'), '2026-12-02');
  assert.equal(toDateKey('2026-12-02T10:00:00+07:00'), '2026-12-02');
  assert.equal(toDateKey(''), '');
  assert.equal(toDateKey('bukan tanggal'), '');

  assert.equal(extractTimeHHMM('2026-12-02 06:15:30'), '06:15');
  assert.equal(extractTimeHHMM('2026-12-01T23:30:00.000Z'), '06:30');
  assert.equal(extractTimeHHMM('2026-12-02'), '');
  assert.equal(extractTime('2026-12-01T23:30:00.000Z'), '06:30:00');
  assert.equal(extractTime('2026-12-02'), '00:00:00');
  assert.equal(extractTime('14:05'), '14:05:00');
});

test('dateUtils: formatDateHeaderID always resolves 2026-12-02 to Rabu', () => {
  for (const tz of ['Asia/Jakarta', 'UTC', 'America/Los_Angeles', 'Pacific/Kiritimati']) {
    process.env.TZ = tz;
    assert.match(formatDateHeaderID('2026-12-02'), /^Rabu, 2 Des 2026$/, tz);
    assert.equal(toDateKey('2026-12-02 00:00:00'), '2026-12-02', tz);
  }
  process.env.TZ = 'Asia/Jakarta';
  assert.match(formatDateHeaderID('2026-12-01T23:30:00.000Z'), /^Rabu/);
  assert.equal(formatDateHeaderID(''), '-');
});

test('dateUtils: local timestamps never contain Z and edit round-trips keep the date', () => {
  const ts = buildLocalTimestamp('2026-12-02');
  assert.ok(ts.startsWith('2026-12-02 '), ts);
  assert.ok(!ts.includes('Z') && !ts.includes('T'), ts);
  assert.match(ts, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
  assert.match(getNowTimestamp(), /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
  assert.equal(getNowTimestamp().slice(0, 10), getTodayDateKey());
  assert.equal(buildLocalTimestamp('2026-12-02', '06:05'), '2026-12-02 06:05:00');

  // Simulate open -> save Edit modal 3x, both for local strings and Sheets ISO-UTC values
  for (const start of ['2026-12-02 06:30:00', '2026-12-01T23:30:00.000Z']) {
    let stored = start;
    for (let i = 0; i < 3; i++) {
      const formDate = toDateKey(stored);
      const formJam = extractTime(stored);
      stored = buildLocalTimestamp(formDate, formJam);
      assert.equal(stored, '2026-12-02 06:30:00', `${start} round ${i + 1}`);
    }
  }
});

test('dateUtils: BON TANGGAL_BON and CSV import normalize ISO UTC to local date', () => {
  let snap = createEmptySnapshot();
  snap = applyOptimisticMutation(snap, 'add_transaksi', {
    id_transaksi: 'TRX-TZ',
    timestamp: '2026-12-01T23:30:00.000Z',
    nama_layanan: 'Pulsa',
    nama_sumber: '',
    nama_pelanggan: 'Rina',
    nominal_produk: 10000,
    arah_mutasi: 'KELUAR_SALDO',
    mutasi_cash: 0,
    mutasi_saldo: -10000,
    fee_cash: 0,
    fee_saldo: 0,
    status_bayar: 'BON',
    nominal_tagihan: 12000,
  });
  assert.equal(snap.bon[0].TANGGAL_BON, '2026-12-02');

  const parsed = parseAndValidateImport({
    targetSheet: 'MUTASI_KAS',
    fileName: 'mutasi.csv',
    fileText: [
      'TIMESTAMP,JENIS_ASET,KATEGORI_MUTASI,NOMINAL_MUTASI,KETERANGAN',
      '2026-12-01T23:30:00.000Z,CASH,MODAL_AWAL,100000,Modal',
      '2026-12-02,CASH,MODAL_AWAL,50000,Modal 2',
      'kemarin,CASH,MODAL_AWAL,50000,Salah',
    ].join('\n'),
  });
  assert.equal(parsed.validRows[0].payload.timestamp, '2026-12-02 06:30:00');
  assert.equal(parsed.validRows[1].payload.timestamp, '2026-12-02 00:00:00');
  assert.equal(parsed.errors.length, 1);
  assert.equal(parsed.errors[0].row, 4);
});

test('Pillar 3: errorMapper maps Auth, RLS, Duplicate, Check Constraints, Network & Unknown cleanly', () => {
  const invalidCreds = mapError({ message: 'Invalid login credentials' });
  assert.equal(invalidCreds.category, 'auth');
  assert.match(invalidCreds.message, /Email atau kata sandi salah/i);

  const unconfirmed = mapError({ message: 'Email not confirmed' });
  assert.equal(unconfirmed.category, 'auth');
  assert.match(unconfirmed.message, /belum terverifikasi/i);

  const expired = mapError({ message: 'JWT expired', status: 401 });
  assert.equal(expired.isUnauthorized, true);
  assert.match(expired.message, /Sesi login berakhir/i);

  const rls = mapError({ code: '42501', message: 'permission denied' });
  assert.equal(rls.isPermissionError, true);
  assert.match(rls.message, /Akses ditolak/i);

  const dup = mapError({ code: '23505', message: 'duplicate key value violates unique constraint' });
  assert.equal(dup.isDuplicateKey, true);

  const checkViolation = mapError({ code: '23514', message: 'new row violates check constraint' });
  assert.equal(checkViolation.isValidationError, true);
  assert.match(checkViolation.message, /Nilai input tidak valid/i);

  const net = mapError(new TypeError('Failed to fetch'));
  assert.equal(net.isNetworkError, true);
  assert.match(net.message, /antrean offline/i);

  const aborted = mapError(Object.assign(new Error('The operation was aborted'), { name: 'AbortError' }));
  assert.equal(aborted.isNetworkError, true);
  assert.equal(aborted.isTimeout, true);

  const unknown = formatErrorForUser({ message: 'postgres strange failure XYZ' }, 'Gagal menyimpan');
  assert.match(unknown, /^Gagal menyimpan \(postgres strange failure XYZ\)$/);
});

test('Pillar 2: createRememberMeStorage isolates localStorage vs sessionStorage based on preference', () => {
  const makeMockStorage = () => {
    const map = new Map();
    return {
      getItem: (k) => (map.has(k) ? map.get(k) : null),
      setItem: (k, v) => map.set(k, String(v)),
      removeItem: (k) => map.delete(k),
      _map: map,
    };
  };

  const local = makeMockStorage();
  const session = makeMockStorage();
  const adapter = createRememberMeStorage({ local, session });

  // Default rememberMe === true
  assert.equal(getRememberMePreference(local), true);
  adapter.setItem('sb-test-auth-token', 'tok-local');
  assert.equal(local.getItem('sb-test-auth-token'), 'tok-local');
  assert.equal(session.getItem('sb-test-auth-token'), null);
  assert.equal(adapter.getItem('sb-test-auth-token'), 'tok-local');

  // Switch to rememberMe === false -> writes to sessionStorage & clears localStorage copy
  setRememberMePreference(false, local);
  assert.equal(local.getItem(REMEMBER_ME_KEY), 'false');
  assert.equal(getRememberMePreference(local), false);
  adapter.setItem('sb-test-auth-token', 'tok-session');
  assert.equal(session.getItem('sb-test-auth-token'), 'tok-session');
  assert.equal(local.getItem('sb-test-auth-token'), null);
  assert.equal(adapter.getItem('sb-test-auth-token'), 'tok-session');

  // removeItem cleans BOTH storages
  local.setItem('sb-test-auth-token', 'stale-local');
  adapter.removeItem('sb-test-auth-token');
  assert.equal(local.getItem('sb-test-auth-token'), null);
  assert.equal(session.getItem('sb-test-auth-token'), null);
});

test('Pillar 4: offline pay_bon replay is idempotent, extractPendingEntityIds & batch failure isolation work', () => {
  let snap = createEmptySnapshot();
  snap = applyOptimisticMutation(snap, 'add_bon', {
    id_bon: 'BON-IDEM',
    nama_pelanggan: 'Pak Budi',
    tanggal_bon: '2026-12-05',
    nominal_tagihan: 100000,
    total_dibayar: 0,
  });

  const payPayload = {
    id_pembayaran: 'PAY-IDEM-1',
    id_bon: 'BON-IDEM',
    timestamp: '2026-12-05 10:00:00',
    nominal_bayar: 40000,
    metode_bayar: 'CASH',
    catatan: 'Cicilan 1',
  };

  // Re-apply identical pay_bon twice (e.g., bootstrap overlay + retry)
  snap = applyOptimisticMutation(snap, 'pay_bon', payPayload);
  snap = applyOptimisticMutation(snap, 'pay_bon', payPayload);

  assert.equal(snap.pembayaran_bon.length, 1);
  assert.equal(snap.mutasi_kas.length, 1);
  assert.equal(snap.bon[0].TOTAL_DIBAYAR, 40000);
  assert.equal(snap.bon[0].SISA_TAGIHAN, 60000);
  assert.equal(snap.ringkasan['SALDO CASH SAAT INI'], 40000);

  // Pending badges should include pending items and exclude permanently failed items
  const ids = extractPendingEntityIds([
    { id: 1, status: 'pending', action: 'add_transaksi', payload: { id_transaksi: 'TRX-P1' } },
    { id: 2, status: 'pending', action: 'pay_bon', payload: { id_pembayaran: 'PAY-P2', id_bon: 'BON-1' } },
    { id: 3, status: 'failed', action: 'add_mutasi', payload: { id_mutasi: 'MTS-F3' } },
  ]);
  assert.equal(ids.has('TRX-P1'), true);
  assert.equal(ids.has('PAY-P2'), true);
  assert.equal(ids.has('MTS-PAY-P2'), true);
  assert.equal(ids.has('BON-1'), true);
  assert.equal(ids.has('MTS-F3'), false);

  // Permanent validation failure in batch does not block surrounding valid items
  const { succeededIds, failedItems } = partitionBatchSyncResults(
    [{ id: 10 }, { id: 11 }, { id: 12 }],
    [
      { ok: true, id: 'A' },
      { ok: false, id: 'B', error: 'Nominal tidak valid', isNetworkError: false },
      { ok: true, id: 'C' },
    ],
  );
  assert.deepEqual(succeededIds, [10, 12]);
  assert.deepEqual(failedItems, [{ id: 11, error: 'Nominal tidak valid' }]);

  // Overpayment guard rejects > remaining balance and non-positive amounts
  assert.equal(validateBonPaymentAmount(20000, 20000), '');
  assert.match(validateBonPaymentAmount(25000, 20000), /melebihi sisa tagihan/i);
  assert.match(validateBonPaymentAmount(0, 20000), /lebih dari 0/i);
  assert.match(validateBonPaymentAmount('abc', 20000), /lebih dari 0/i);
});

test('Anti-Duplication: findPotentialDuplicateTransaction detects exact same-day match and ignores deleted or distinct rows', () => {
  const existing = [
    {
      ID_TRANSAKSI: 'TRX-1',
      TIMESTAMP: '2026-12-06 08:15:00',
      NAMA_LAYANAN: 'Transfer Bank (TF)',
      NOMINAL_PRODUK: 190000,
      MUTASI_CASH: 190000,
      MUTASI_SALDO: -190000,
      FEE_CASH: 5000,
      FEE_SALDO: 0,
      STATUS_BAYAR: 'LUNAS',
      DIHAPUS: 'TIDAK',
    },
    {
      ID_TRANSAKSI: 'TRX-DEL',
      TIMESTAMP: '2026-12-06 07:00:00',
      NAMA_LAYANAN: 'Pulsa',
      NOMINAL_PRODUK: 50000,
      MUTASI_CASH: 50000,
      MUTASI_SALDO: -50000,
      FEE_CASH: 2000,
      FEE_SALDO: 0,
      STATUS_BAYAR: 'LUNAS',
      DIHAPUS: 'YA',
    },
  ];

  const dup = findPotentialDuplicateTransaction(existing, {
    timestamp: '2026-12-06 09:00:00',
    nama_layanan: 'transfer bank (tf)',
    nominal_produk: 190000,
    mutasi_cash: 190000,
    mutasi_saldo: -190000,
    fee_cash: 5000,
    fee_saldo: 0,
    status_bayar: 'LUNAS',
  });
  assert.equal(dup?.ID_TRANSAKSI, 'TRX-1');

  // Different date -> not duplicate
  assert.equal(
    findPotentialDuplicateTransaction(existing, {
      timestamp: '2026-12-07 09:00:00',
      nama_layanan: 'Transfer Bank (TF)',
      nominal_produk: 190000,
      mutasi_cash: 190000,
      mutasi_saldo: -190000,
      fee_cash: 5000,
      fee_saldo: 0,
      status_bayar: 'LUNAS',
    }),
    null,
  );

  // Deleted row -> ignored
  assert.equal(
    findPotentialDuplicateTransaction(existing, {
      timestamp: '2026-12-06 09:00:00',
      nama_layanan: 'Pulsa',
      nominal_produk: 50000,
      mutasi_cash: 50000,
      mutasi_saldo: -50000,
      fee_cash: 2000,
      fee_saldo: 0,
      status_bayar: 'LUNAS',
    }),
    null,
  );

  // Different fee -> not duplicate
  assert.equal(
    findPotentialDuplicateTransaction(existing, {
      timestamp: '2026-12-06 09:00:00',
      nama_layanan: 'Transfer Bank (TF)',
      nominal_produk: 190000,
      mutasi_cash: 190000,
      mutasi_saldo: -190000,
      fee_cash: 3000,
      fee_saldo: 0,
      status_bayar: 'LUNAS',
    }),
    null,
  );
});

test('Anti-Duplication: deterministic id_bon, dedupeSnapshot PK cleanup & syncQueue target dedup', () => {
  const trxId = 'TRX-1796500000000-ABCD';
  const expectedBonId = buildDeterministicBonId(trxId);
  assert.equal(expectedBonId, 'BON-1796500000000-ABCD');

  let snap = createEmptySnapshot();
  snap = applyOptimisticMutation(snap, 'add_transaksi', {
    id_transaksi: trxId,
    id_bon: expectedBonId,
    timestamp: '2026-12-06 06:25:00',
    nama_layanan: 'Pulsa',
    nama_sumber: '',
    nama_pelanggan: 'Siti',
    nominal_produk: 25000,
    arah_mutasi: 'KELUAR_SALDO',
    mutasi_cash: 0,
    mutasi_saldo: -25000,
    fee_cash: 0,
    fee_saldo: 0,
    status_bayar: 'BON',
    nominal_tagihan: 27000,
  });
  assert.equal(snap.transaksi[0].ID_BON, expectedBonId);
  assert.equal(snap.bon[0].ID_BON, expectedBonId);

  // Snapshot deduplication across all 6 arrays
  const deduped = dedupeSnapshot({
    master: [
      { TIPE: 'LAYANAN', KODE: 'LYN-001', NAMA_NILAI: 'Pulsa' },
      { TIPE: 'LAYANAN', KODE: 'LYN-001', NAMA_NILAI: 'Pulsa Duplikat' },
    ],
    transaksi: [
      { ID_TRANSAKSI: 'TRX-A', NOMINAL_PRODUK: 10000 },
      { ID_TRANSAKSI: 'TRX-A', NOMINAL_PRODUK: 10000 },
    ],
    mutasi_kas: [
      { ID_MUTASI: 'MTS-1', NOMINAL_MUTASI: 5000 },
      { ID_MUTASI: 'MTS-1', NOMINAL_MUTASI: 5000 },
    ],
    bon: [
      { ID_BON: 'BON-1' },
      { ID_BON: 'BON-1' },
    ],
    pembayaran_bon: [
      { ID_PEMBAYARAN: 'PAY-1' },
      { ID_PEMBAYARAN: 'PAY-1' },
    ],
    data_nomor: [
      { ID_NOMOR: 'NMR-1' },
      { ID_NOMOR: 'NMR-1' },
    ],
  });
  assert.equal(deduped.master.length, 1);
  assert.equal(deduped.transaksi.length, 1);
  assert.equal(deduped.mutasi_kas.length, 1);
  assert.equal(deduped.bon.length, 1);
  assert.equal(deduped.pembayaran_bon.length, 1);
  assert.equal(deduped.data_nomor.length, 1);

  // syncQueue deduplication by action + target ID
  const queue = [
    { id: 1, action: 'add_transaksi', payload: { id_transaksi: 'TRX-1' } },
    { id: 2, action: 'update_bon', payload: { id_bon: 'BON-9', nominal_tagihan: 20000 } },
  ];
  assert.deepEqual(
    resolveSyncQueueUpsert(queue, 'add_transaksi', { id_transaksi: 'TRX-1' }),
    { mode: 'skip', existingId: 1 },
  );
  assert.deepEqual(
    resolveSyncQueueUpsert(queue, 'update_bon', { id_bon: 'BON-9', nominal_tagihan: 25000 }),
    { mode: 'update', existingId: 2 },
  );
  assert.deepEqual(
    resolveSyncQueueUpsert(queue, 'add_transaksi', { id_transaksi: 'TRX-2' }),
    { mode: 'insert' },
  );
});

test('Cash-flow direction guard & CUSTOM imbalance warnings', () => {
  assert.equal(inferDefaultFlow('Setor Tunai'), 'MASUK_SALDO');
  assert.equal(inferDefaultFlow('Tarik Tunai (Tartun)'), 'MASUK_SALDO');
  assert.equal(inferDefaultFlow('Tarik PKH'), 'MASUK_SALDO');
  assert.equal(inferDefaultFlow('Pulsa'), 'KELUAR_SALDO');
  assert.equal(inferDefaultFlow('Transfer Bank (TF)'), 'KELUAR_SALDO');

  const tartunWarn = getTransactionFlowWarning({
    namaLayanan: 'Tarik Tunai (Tartun)',
    arahMutasi: 'KELUAR_SALDO',
    statusBayar: 'LUNAS',
  });
  assert.equal(tartunWarn?.type, 'cash_in_guard');

  const setorWarn = getTransactionFlowWarning({
    namaLayanan: 'Setor Tunai',
    arahMutasi: 'KELUAR_SALDO',
    statusBayar: 'LUNAS',
  });
  assert.equal(setorWarn?.type, 'cash_in_guard');

  assert.equal(
    getTransactionFlowWarning({
      namaLayanan: 'Tarik PKH',
      arahMutasi: 'MASUK_SALDO',
      statusBayar: 'LUNAS',
    }),
    null,
  );

  const customWarn = getTransactionFlowWarning({
    namaLayanan: 'Transfer Bank (TF)',
    arahMutasi: 'CUSTOM',
    statusBayar: 'LUNAS',
    mutasiCash: 50000,
    mutasiSaldo: -40000,
  });
  assert.equal(customWarn?.type, 'custom_imbalance');
  assert.equal(customWarn?.diff, 10000);

  assert.equal(
    getTransactionFlowWarning({
      namaLayanan: 'Transfer Bank (TF)',
      arahMutasi: 'CUSTOM',
      statusBayar: 'LUNAS',
      mutasiCash: 50000,
      mutasiSaldo: -50000,
    }),
    null,
  );

  assert.equal(
    getTransactionFlowWarning({
      namaLayanan: 'Biaya Admin / Parkir',
      arahMutasi: 'CUSTOM',
      statusBayar: 'LUNAS',
      mutasiCash: 2000,
      mutasiSaldo: 0,
    }),
    null,
  );

  assert.equal(
    getTransactionFlowWarning({
      namaLayanan: 'Topup E-Wallet',
      arahMutasi: 'CUSTOM',
      statusBayar: 'BON',
      mutasiCash: 0,
      mutasiSaldo: -50000,
    }),
    null,
  );
});

test('Cek Saldo Real reconciliation diff calculation', () => {
  const klop = computeReconciliationDiff({
    systemCash: 1172500,
    systemSaldo: 3277436,
    realCash: 1172500,
    realSaldo: 3277436,
  });
  assert.equal(klop.isBalanced, true);
  assert.equal(klop.selisihCash, 0);
  assert.equal(klop.selisihSaldo, 0);
  assert.equal(klop.selisihTotal, 0);

  const mismatch = computeReconciliationDiff({
    systemCash: 1172500,
    systemSaldo: 3277436,
    realCash: 1122500,
    realSaldo: 3287436,
  });
  assert.equal(mismatch.isBalanced, false);
  assert.equal(mismatch.selisihCash, -50000);
  assert.equal(mismatch.selisihSaldo, 10000);
  assert.equal(mismatch.selisihTotal, -40000);
  assert.equal(mismatch.systemTotal, 4449936);
  assert.equal(mismatch.realTotal, 4409936);
});

test('Month filter helpers and SQL CHECK constraints presence', () => {
  assert.equal(toMonthKey('2026-12-07 08:30:00'), '2026-12');
  assert.equal(formatMonthLabelID('2026-12'), 'Desember 2026');
  assert.equal(formatMonthLabelID('2026-11'), 'November 2026');

  const months = extractMonthKeys([
    { TIMESTAMP: '2026-10-15 09:00:00' },
    { TIMESTAMP: '2026-12-01 00:15:00' },
    { TIMESTAMP: '2026-11-28 23:50:00' },
    { TIMESTAMP: '2026-12-07 10:00:00' },
  ]);
  assert.deepEqual(months, ['2026-12', '2026-11', '2026-10']);

  assert.equal(matchesMonthFilter('2026-11-28 23:50:00', 'ALL'), true);
  assert.equal(matchesMonthFilter('2026-11-28 23:50:00', '2026-11'), true);
  assert.equal(matchesMonthFilter('2026-11-28 23:50:00', '2026-12'), false);

  const sql = fs.readFileSync(
    path.resolve('supabase/migrations/001_tatacell_schema.sql'),
    'utf8',
  );
  assert.match(sql, /chk_transaksi_status_bayar/);
  assert.match(sql, /chk_transaksi_non_negative/);
  assert.match(sql, /chk_transaksi_ts_format/);
});
