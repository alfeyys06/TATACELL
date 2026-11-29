import assert from 'node:assert/strict';
import test from 'node:test';
import { parseAndValidateImport, parseCsvText } from '../src/utils/csv.js';
import { applyOptimisticMutation } from '../src/db/localDb.js';
import { createEmptySnapshot } from '../src/utils/schema.js';
import {
  buildWhatsappUrl,
  getDueDateStatus,
  isDateKeyInRange,
  todayDateInput,
  toLocalDateKey,
} from '../src/utils/format.js';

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

  // 2. Add LUNAS transaction (Cash +52000, Saldo -50000, Fee +2000)
  snap = applyOptimisticMutation(snap, 'add_transaksi', {
    id_transaksi: 'TRX-1',
    timestamp: '2026-11-30 09:00:00',
    nama_layanan: 'Pulsa',
    nama_sumber: 'Orderkuota',
    nama_pelanggan: 'Umum',
    nominal_produk: 50000,
    arah_mutasi: 'KELUAR_SALDO',
    mutasi_cash: 52000,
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
    fee_cash: 2500,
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
  assert.equal(toLocalDateKey('2026-11-25 14:30:00'), '2026-11-25');
  assert.equal(isDateKeyInRange('2026-11-25', { from: '2026-11-20', to: '2026-11-30' }), true);
  assert.equal(isDateKeyInRange('2026-11-19', { from: '2026-11-20', to: '2026-11-30' }), false);

  const overdue = getDueDateStatus('2020-01-01', 'BELUM_LUNAS');
  assert.equal(overdue?.tone, 'danger');
  assert.equal(overdue?.label, 'Lewat Jatuh Tempo');

  const todayDue = getDueDateStatus(todayDateInput(), 'SEBAGIAN');
  assert.equal(todayDue?.tone, 'warning');
  assert.equal(getDueDateStatus('2020-01-01', 'LUNAS'), null);

  const url = buildWhatsappUrl('0812-3456-7890', 'Halo Kak');
  assert.equal(url, 'https://wa.me/6281234567890?text=Halo%20Kak');
});
