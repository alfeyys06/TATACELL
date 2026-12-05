import { SHEET_HEADERS } from "./schema.js";
import { computeTransactionAccounting } from "./transactionMath.js";
import {
  backupFileTimestamp,
  buildLocalTimestamp,
  getNowTimestamp,
  toDateKey,
} from "./dateUtils.js";
import { generateClientId } from "./format.js";

function escapeCsvCell(value) {
  const str = value === null || value === undefined ? "" : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

// WHY: Prefix UTF-8 BOM (\uFEFF) so Microsoft Excel opens Indonesian characters and numbers cleanly without encoding glitches.
export function exportTableToCsv(sheetName, rows) {
  const headers = SHEET_HEADERS[sheetName];
  if (!headers) throw new Error(`Header sheet ${sheetName} tidak dikenali.`);

  const lines = [headers.join(",")];
  for (const row of rows) {
    lines.push(headers.map((h) => escapeCsvCell(row[h])).join(","));
  }

  const csvContent = `\uFEFF${lines.join("\r\n")}`;
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  triggerDownload(blob, `TataCell_${sheetName}_${backupFileTimestamp()}.csv`);
}

export function downloadCsvTemplate(sheetName) {
  const headers = SHEET_HEADERS[sheetName];
  if (!headers) throw new Error(`Template sheet ${sheetName} tidak tersedia.`);

  const sampleBySheet = {
    TRANSAKSI: [
      "",
      getNowTimestamp(),
      "Pulsa",
      "Orderkuota",
      "Budi",
      "081234567890",
      "50000",
      "KELUAR_SALDO",
      "50000",
      "-50000",
      "2000",
      "0",
      "2000",
      "LUNAS",
      "",
      "Contoh baris impor",
      "TIDAK",
    ],
    MUTASI_KAS: [
      "",
      getNowTimestamp(),
      "CASH",
      "MODAL_AWAL",
      "1000000",
      "Modal awal laci",
      "",
      "TIDAK",
    ],
    DATA_NOMOR: [
      "",
      "Budi",
      "NO_HP",
      "Telkomsel",
      "081234567890",
      "Nomor pribadi",
      "TIDAK",
    ],
  };

  const lines = [headers.join(",")];
  if (sampleBySheet[sheetName]) {
    lines.push(sampleBySheet[sheetName].map(escapeCsvCell).join(","));
  }

  const blob = new Blob([`\uFEFF${lines.join("\r\n")}`], {
    type: "text/csv;charset=utf-8;",
  });
  triggerDownload(blob, `Template_${sheetName}_TataCell.csv`);
}

export function exportFullBackupJson(snapshot) {
  const payload = {
    app: "Tata Cell POS",
    schemaVersion: "supabase-cloud-v1",
    exportedAt: getNowTimestamp(),
    data: snapshot,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: "application/json;charset=utf-8;",
  });
  triggerDownload(blob, `TataCell_Backup_${backupFileTimestamp()}.json`);
}

// WHY: Lightweight RFC-4180 state-machine CSV parser avoids heavy dependencies while supporting quoted commas and embedded newlines.
export function parseCsvText(rawText) {
  const text = String(rawText || "").replace(/^\uFEFF/, "");
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\r" && next === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      i++;
    } else if (ch === "\n" || ch === "\r") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter((r) => r.some((cell) => cell.trim() !== ""));
}

function normalizeHeader(h) {
  return String(h || "")
    .trim()
    .toUpperCase();
}

export function parseAndValidateImport({ targetSheet, fileName, fileText }) {
  const isJson = fileName.toLowerCase().endsWith(".json");
  let rawObjects = [];

  if (isJson) {
    const parsed = JSON.parse(fileText);
    const keyMap = {
      TRANSAKSI: "transaksi",
      MUTASI_KAS: "mutasi_kas",
      DATA_NOMOR: "data_nomor",
    };
    if (Array.isArray(parsed)) {
      rawObjects = parsed;
    } else if (parsed?.data?.[keyMap[targetSheet]]) {
      rawObjects = parsed.data[keyMap[targetSheet]];
    } else if (parsed?.[keyMap[targetSheet]]) {
      rawObjects = parsed[keyMap[targetSheet]];
    } else {
      throw new Error(
        `File JSON tidak memiliki array data untuk tabel ${targetSheet}.`,
      );
    }
  } else {
    const matrix = parseCsvText(fileText);
    if (matrix.length < 2) {
      throw new Error("File CSV kosong atau hanya berisi baris header.");
    }
    const headers = matrix[0].map(normalizeHeader);
    rawObjects = matrix.slice(1).map((cols) => {
      const obj = {};
      headers.forEach((h, idx) => {
        obj[h] = cols[idx] !== undefined ? String(cols[idx]).trim() : "";
      });
      return obj;
    });
  }

  const validRows = [];
  const errors = [];

  rawObjects.forEach((raw, idx) => {
    const rowNumber = idx + 2;
    const rec = {};
    for (const [k, v] of Object.entries(raw)) {
      rec[normalizeHeader(k)] = v;
    }

    // WHY: ISO "...Z" / date-only imports are normalized to local "YYYY-MM-DD HH:mm:ss" so the date never shifts.
    const rawTs = String(rec.TIMESTAMP || "").trim();
    const timestamp = !rawTs
      ? getNowTimestamp()
      : toDateKey(rawTs)
        ? buildLocalTimestamp(rawTs, rawTs)
        : "";
    if (targetSheet !== "DATA_NOMOR" && !timestamp) {
      errors.push({
        row: rowNumber,
        reason: "TIMESTAMP tidak valid (gunakan YYYY-MM-DD HH:mm:ss)",
      });
      return;
    }

    if (targetSheet === "TRANSAKSI") {
      const layanan = String(rec.NAMA_LAYANAN || "").trim();
      const sumber = String(rec.NAMA_SUMBER || "").trim();
      const nominal = Number(rec.NOMINAL_PRODUK);
      const status = String(rec.STATUS_BAYAR || "LUNAS")
        .trim()
        .toUpperCase();
      const pelanggan = String(rec.NAMA_PELANGGAN || "").trim();

      if (!layanan) {
        errors.push({ row: rowNumber, reason: "NAMA_LAYANAN wajib diisi" });
        return;
      }
      if (!sumber) {
        errors.push({ row: rowNumber, reason: "NAMA_SUMBER wajib diisi" });
        return;
      }
      if (!Number.isFinite(nominal) || nominal <= 0) {
        errors.push({
          row: rowNumber,
          reason: "NOMINAL_PRODUK harus angka > 0",
        });
        return;
      }
      if (status === "BON" && !pelanggan) {
        errors.push({
          row: rowNumber,
          reason: "NAMA_PELANGGAN wajib diisi jika STATUS_BAYAR = BON",
        });
        return;
      }

      const feeCashInput = Number(rec.FEE_CASH) || 0;
      const feeSaldoInput = Number(rec.FEE_SALDO) || 0;
      const arah = String(rec.ARAH_MUTASI || "KELUAR_SALDO")
        .trim()
        .toUpperCase();
      const acct = computeTransactionAccounting({
        nominalProduk: nominal,
        arahMutasi: arah,
        hasFee: feeCashInput > 0 || feeSaldoInput > 0,
        feeMode:
          feeCashInput > 0 && feeSaldoInput > 0
            ? "BOTH"
            : feeSaldoInput > 0
              ? "SALDO"
              : "CASH",
        feeCashInput,
        feeSaldoInput,
        statusBayar: status,
      });

      validRows.push({
        action: "add_transaksi",
        payload: {
          id_transaksi:
            String(rec.ID_TRANSAKSI || "").trim() || generateClientId("TRX"),
          timestamp,
          nama_layanan: layanan,
          nama_sumber: sumber,
          nama_pelanggan: pelanggan || "Umum",
          nomor_tujuan: String(rec.NOMOR_TUJUAN || "").trim(),
          nominal_produk: nominal,
          arah_mutasi: arah,
          mutasi_cash:
            status === "BON"
              ? 0
              : rec.MUTASI_CASH !== "" && rec.MUTASI_CASH !== undefined
                ? Number(rec.MUTASI_CASH)
                : acct.mutasiCash,
          mutasi_saldo:
            rec.MUTASI_SALDO !== "" && rec.MUTASI_SALDO !== undefined
              ? Number(rec.MUTASI_SALDO)
              : acct.mutasiSaldo,
          fee_cash: acct.feeCash,
          fee_saldo: acct.feeSaldo,
          status_bayar: status,
          nominal_tagihan: status === "BON" ? acct.suggestedTagihan : 0,
          jatuh_tempo: "",
          catatan: String(rec.CATATAN || "").trim(),
        },
        previewLabel: `${layanan} • ${sumber} • Rp ${nominal.toLocaleString("id-ID")}`,
      });
    } else if (targetSheet === "MUTASI_KAS") {
      const jenisAset = String(rec.JENIS_ASET || "")
        .trim()
        .toUpperCase();
      const kategori = String(rec.KATEGORI_MUTASI || "")
        .trim()
        .toUpperCase();
      const nominal = Number(rec.NOMINAL_MUTASI);

      if (jenisAset !== "CASH" && jenisAset !== "SALDO") {
        errors.push({
          row: rowNumber,
          reason: "JENIS_ASET harus CASH atau SALDO",
        });
        return;
      }
      if (!kategori) {
        errors.push({ row: rowNumber, reason: "KATEGORI_MUTASI wajib diisi" });
        return;
      }
      if (!Number.isFinite(nominal) || nominal === 0) {
        errors.push({
          row: rowNumber,
          reason: "NOMINAL_MUTASI harus angka tidak nol",
        });
        return;
      }

      validRows.push({
        action: "add_mutasi",
        payload: {
          id_mutasi:
            String(rec.ID_MUTASI || "").trim() || generateClientId("MTS"),
          timestamp,
          jenis_aset: jenisAset,
          kategori_mutasi: kategori,
          nominal_mutasi: nominal,
          keterangan: String(rec.KETERANGAN || "").trim(),
          referensi_id: String(rec.REFERENSI_ID || "").trim(),
        },
        previewLabel: `${jenisAset} • ${kategori} • Rp ${nominal.toLocaleString("id-ID")}`,
      });
    } else if (targetSheet === "DATA_NOMOR") {
      const pemilik = String(rec.NAMA_PEMILIK || "").trim();
      const nomor = String(rec.NOMOR_TUJUAN || "").trim();
      if (!pemilik) {
        errors.push({ row: rowNumber, reason: "NAMA_PEMILIK wajib diisi" });
        return;
      }
      if (!nomor) {
        errors.push({ row: rowNumber, reason: "NOMOR_TUJUAN wajib diisi" });
        return;
      }

      validRows.push({
        action: "save_nomor",
        payload: {
          id_nomor:
            String(rec.ID_NOMOR || "").trim() || generateClientId("NMR"),
          nama_pemilik: pemilik,
          jenis_nomor: String(rec.JENIS_NOMOR || "NO_HP")
            .trim()
            .toUpperCase(),
          penyedia_bank: String(rec.PENYEDIA_BANK || "").trim(),
          nomor_tujuan: nomor,
          catatan: String(rec.CATATAN || "").trim(),
        },
        previewLabel: `${pemilik} • ${nomor}`,
      });
    }
  });

  return {
    totalRows: rawObjects.length,
    validRows,
    errors,
  };
}
