#!/usr/bin/env node
/**
 * TATA CELL - One-Off Production Migration from Excel (.xlsx) to Supabase Cloud
 * Usage:
 *   node scripts/migrate-from-xlsx.mjs [path/to/backup.xlsx] [--dry-run]
 * Env:
 *   SUPABASE_URL (or VITE_SUPABASE_URL)
 *   SUPABASE_SERVICE_ROLE_KEY
 */
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { createClient } from "@supabase/supabase-js";
import { recomputeRingkasanFromLists } from "../src/utils/transactionMath.js";
import { parseTataCellWorkbook } from "../src/utils/xlsxParser.js";

process.env.TZ = "Asia/Jakarta";

function loadEnvFiles() {
  for (const name of [".env", ".env.local"]) {
    const full = path.resolve(process.cwd(), name);
    if (!fs.existsSync(full)) continue;
    const lines = fs.readFileSync(full, "utf8").split(/\r?\n/);
    for (const raw of lines) {
      const line = raw.trim();
      if (!line || line.startsWith("#")) continue;
      const eq = line.indexOf("=");
      if (eq <= 0) continue;
      const key = line.slice(0, eq).trim();
      let val = line.slice(eq + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (!(key in process.env)) process.env[key] = val;
    }
  }
}

function resolveXlsxPath(argPath) {
  if (argPath) return path.resolve(process.cwd(), argPath);
  for (const candidate of [
    "TataCell_Production (1).xlsx",
    "TataCell_Production (1)_2.xlsx",
  ]) {
    const p = path.resolve(process.cwd(), candidate);
    if (fs.existsSync(p)) return p;
  }
  throw new Error(
    "File Excel produksi tidak ditemukan. Sertakan path file .xlsx sebagai argumen.",
  );
}

const KPI_PAIRS = [
  ["SALDO CASH SAAT INI", "saldo_cash"],
  ["SALDO DIGITAL SAAT INI", "saldo_digital"],
  ["TOTAL OMZET NOMINAL", "total_omzet"],
  ["TOTAL FEE CASH", "total_fee_cash"],
  ["TOTAL FEE SALDO", "total_fee_saldo"],
  ["TOTAL PENDAPATAN FEE", "total_pendapatan_fee"],
  ["TOTAL PIUTANG TERSISA", "total_piutang"],
  ["JUMLAH TRANSAKSI", "jumlah_transaksi"],
];

async function upsertChunked(supabase, table, rows, conflict) {
  const CHUNK = 100;
  for (let i = 0; i < rows.length; i += CHUNK) {
    const batch = rows.slice(i, i + CHUNK);
    const { error } = await supabase
      .from(table)
      .upsert(batch, { onConflict: conflict });
    if (error) {
      throw new Error(`Upsert gagal pada tabel ${table}: ${error.message}`);
    }
  }
}

async function main() {
  loadEnvFiles();
  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  const fileArg = args.find((a) => !a.startsWith("--"));
  const xlsxPath = resolveXlsxPath(fileArg);

  console.log(`Membaca workbook: ${path.basename(xlsxPath)}`);
  const buf = fs.readFileSync(xlsxPath);
  const { tables, snapshot, expectedRingkasan } = await parseTataCellWorkbook(
    buf,
    (slice) => zlib.inflateRawSync(slice),
  );

  console.log(
    `Terbaca: master=${tables.master.length}, transaksi=${tables.transaksi.length}, mutasi_kas=${tables.mutasi_kas.length}, bon=${tables.bon.length}, pembayaran_bon=${tables.pembayaran_bon.length}, data_nomor=${tables.data_nomor.length}`,
  );

  // Verify timestamp normalization has zero UTC "Z" markers
  const tsRegex = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;
  for (const label of ["transaksi", "mutasi_kas", "pembayaran_bon"]) {
    const bad = tables[label].find((r) => !tsRegex.test(r.timestamp));
    if (bad) {
      throw new Error(
        `Timestamp tidak valid pada ${label}: ${JSON.stringify(bad.timestamp)}`,
      );
    }
  }

  const computedLocal = recomputeRingkasanFromLists(snapshot);
  let localOk = true;
  console.log("\nVerifikasi Lokal vs Sheet RINGKASAN Excel:");
  for (const [excelKey] of KPI_PAIRS) {
    const exp = Number(expectedRingkasan[excelKey] ?? 0);
    const got = Number(computedLocal[excelKey] ?? 0);
    const ok = Math.abs(exp - got) < 0.01;
    if (!ok) localOk = false;
    console.log(
      `  [${ok ? "OK" : "FAIL"}] ${excelKey.padEnd(24)} Excel=${exp} | Computed=${got}`,
    );
  }
  if (!localOk) {
    throw new Error("Perhitungan lokal tidak cocok dengan sheet RINGKASAN Excel.");
  }

  if (dryRun) {
    console.log("\nDry-run selesai: 100% cocok tanpa menulis ke Supabase.");
    return;
  }

  const supabaseUrl = String(
    process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || "",
  ).trim();
  const serviceKey = String(process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  if (!supabaseUrl || !serviceKey) {
    throw new Error(
      "SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY wajib diset sebelum migrasi live.",
    );
  }

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  console.log("\nMengirim data (idempotent upsert) ke Supabase...");
  await upsertChunked(admin, "master", tables.master, "tipe,kode");
  await upsertChunked(admin, "transaksi", tables.transaksi, "id_transaksi");
  await upsertChunked(admin, "mutasi_kas", tables.mutasi_kas, "id_mutasi");
  await upsertChunked(admin, "bon", tables.bon, "id_bon");
  await upsertChunked(
    admin,
    "pembayaran_bon",
    tables.pembayaran_bon,
    "id_pembayaran",
  );
  await upsertChunked(admin, "data_nomor", tables.data_nomor, "id_nomor");

  const { data: viewRow, error: viewErr } = await admin
    .from("v_ringkasan")
    .select("*")
    .single();
  if (viewErr) {
    throw new Error(`Gagal membaca v_ringkasan Supabase: ${viewErr.message}`);
  }

  let dbOk = true;
  console.log("\nVerifikasi v_ringkasan Supabase vs Sheet RINGKASAN Excel:");
  for (const [excelKey, viewCol] of KPI_PAIRS) {
    const exp = Number(expectedRingkasan[excelKey] ?? 0);
    const got = Number(viewRow?.[viewCol] ?? 0);
    const ok = Math.abs(exp - got) < 0.01;
    if (!ok) dbOk = false;
    console.log(
      `  [${ok ? "OK" : "FAIL"}] ${excelKey.padEnd(24)} Excel=${exp} | Supabase=${got}`,
    );
  }

  if (!dbOk) {
    throw new Error("Terdapat selisih antara v_ringkasan Supabase dan Excel RINGKASAN.");
  }

  console.log("\nMigrasi selesai 100% cocok dengan sheet RINGKASAN Excel!");
}

main().catch((err) => {
  console.error(`\n[ERROR] ${err.message}`);
  process.exit(1);
});
