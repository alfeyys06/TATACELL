/**
 * TATA CELL - Zero-dependency OOXML (.xlsx) Parser for Browser & Node.js
 * Parses 7-sheet workbooks without external zip/xlsx dependencies and
 * normalizes Excel serial dates to local WIB ("YYYY-MM-DD HH:mm:ss").
 */
import { buildLocalTimestamp, toDateKey } from "./dateUtils.js";
import { toSafeNumber } from "./transactionMath.js";

const pad = (n) => String(n).padStart(2, "0");

export async function inflateRawBrowser(compressedBytes) {
  if (typeof DecompressionStream === "undefined") {
    throw new Error(
      "Browser tidak mendukung DecompressionStream untuk membaca .xlsx.",
    );
  }
  const stream = new Blob([compressedBytes])
    .stream()
    .pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

const textDecoder = new TextDecoder("utf-8");

function findEocdOffset(bytes) {
  const minOffset = Math.max(0, bytes.length - 65557);
  for (let i = bytes.length - 22; i >= minOffset; i--) {
    if (
      bytes[i] === 0x50 &&
      bytes[i + 1] === 0x4b &&
      bytes[i + 2] === 0x05 &&
      bytes[i + 3] === 0x06
    ) {
      return i;
    }
  }
  throw new Error(
    "File .xlsx tidak valid (End of Central Directory tidak ditemukan).",
  );
}

async function readZipEntries(input, inflateRaw) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const eocd = findEocdOffset(bytes);

  const totalEntries = view.getUint16(eocd + 10, true);
  const cdOffset = view.getUint32(eocd + 16, true);
  const entries = new Map();

  let ptr = cdOffset;
  for (let i = 0; i < totalEntries; i++) {
    if (view.getUint32(ptr, true) !== 0x02014b50) {
      throw new Error("Struktur ZIP Central Directory .xlsx rusak.");
    }
    const method = view.getUint16(ptr + 10, true);
    const compSize = view.getUint32(ptr + 20, true);
    const nameLen = view.getUint16(ptr + 28, true);
    const extraLen = view.getUint16(ptr + 30, true);
    const commentLen = view.getUint16(ptr + 32, true);
    const localOffset = view.getUint32(ptr + 42, true);

    const fileName = textDecoder.decode(
      bytes.subarray(ptr + 46, ptr + 46 + nameLen),
    );
    ptr += 46 + nameLen + extraLen + commentLen;

    if (fileName.endsWith("/")) continue;
    if (view.getUint32(localOffset, true) !== 0x04034b50) continue;

    const lNameLen = view.getUint16(localOffset + 26, true);
    const lExtraLen = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + lNameLen + lExtraLen;
    const rawSlice = bytes.subarray(dataStart, dataStart + compSize);

    entries.set(fileName, async () => {
      if (method === 0) return textDecoder.decode(rawSlice);
      if (method === 8) {
        const inflated = await inflateRaw(rawSlice);
        return textDecoder.decode(
          inflated instanceof Uint8Array ? inflated : new Uint8Array(inflated),
        );
      }
      throw new Error(`Metode kompresi ZIP ${method} tidak didukung.`);
    });
  }

  return entries;
}

function decodeXmlEntities(str) {
  return String(str || "").replace(
    /&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g,
    (_, entity) => {
      if (entity === "amp") return "&";
      if (entity === "lt") return "<";
      if (entity === "gt") return ">";
      if (entity === "quot") return '"';
      if (entity === "apos") return "'";
      if (entity.startsWith("#x")) {
        return String.fromCodePoint(parseInt(entity.slice(2), 16));
      }
      return String.fromCodePoint(parseInt(entity.slice(1), 10));
    },
  );
}

function getAttr(attrStr, name) {
  const re = new RegExp(`(?:^|\\s)${name}="([^"]*)"`, "i");
  const m = attrStr.match(re);
  return m ? decodeXmlEntities(m[1]) : "";
}

function parseSharedStrings(xml) {
  if (!xml) return [];
  const out = [];
  const siRe = /<si(?:\s[^>]*)?>([\s\S]*?)<\/si>/g;
  let m;
  while ((m = siRe.exec(xml))) {
    // Strip phonetic runs so only visible cell text is concatenated.
    const inner = m[1].replace(/<rPh[\s\S]*?<\/rPh>/g, "");
    let buf = "";
    const tRe = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g;
    let tm;
    while ((tm = tRe.exec(inner))) {
      buf += decodeXmlEntities(tm[1]);
    }
    out.push(buf);
  }
  return out;
}

function colRefToIndex(ref) {
  const letters = String(ref || "")
    .replace(/\d+/g, "")
    .toUpperCase();
  let idx = 0;
  for (let i = 0; i < letters.length; i++) {
    idx = idx * 26 + (letters.charCodeAt(i) - 64);
  }
  return Math.max(0, idx - 1);
}

function parseWorksheetRows(xml, sharedStrings) {
  if (!xml) return [];
  const rows = [];
  const rowRe = /<row\b[^>]*>([\s\S]*?)<\/row>/g;
  let rm;
  while ((rm = rowRe.exec(xml))) {
    const rowArr = [];
    const cellRe = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
    let cm;
    let fallbackIdx = 0;
    while ((cm = cellRe.exec(rm[1]))) {
      const attrs = cm[1] || "";
      const body = cm[2] || "";
      const ref = getAttr(attrs, "r");
      const colIdx = ref ? colRefToIndex(ref) : fallbackIdx;
      fallbackIdx = colIdx + 1;

      const type = getAttr(attrs, "t");
      let val = "";
      if (type === "inlineStr") {
        const tm = body.match(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g) || [];
        val = tm
          .map((seg) => decodeXmlEntities(seg.replace(/^<t[^>]*>|<\/t>$/g, "")))
          .join("");
      } else {
        const vm = body.match(/<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/);
        const rawV = vm ? decodeXmlEntities(vm[1]) : "";
        if (type === "s" && rawV !== "") {
          val = sharedStrings[Number(rawV)] ?? "";
        } else if (type === "b") {
          val = rawV === "1" || rawV.toUpperCase() === "TRUE";
        } else {
          val = rawV;
        }
      }
      rowArr[colIdx] = val;
    }
    if (
      rowArr.some((cell) => cell !== undefined && String(cell).trim() !== "")
    ) {
      rows.push(rowArr);
    }
  }
  return rows;
}

function rowsToObjects(rows) {
  if (rows.length < 2) return [];
  const headers = rows[0].map((h) =>
    String(h || "")
      .trim()
      .toUpperCase(),
  );
  return rows.slice(1).map((cols) => {
    const obj = {};
    headers.forEach((h, idx) => {
      if (h) obj[h] = cols[idx] !== undefined ? cols[idx] : "";
    });
    return obj;
  });
}

// WHY: Excel stores local wall-clock dates as serial days since 1899-12-30; reading UTC fields of that epoch yields the exact WIB clock.
export function excelSerialToWibTimestamp(serial) {
  const num = Number(serial);
  if (!Number.isFinite(num) || num <= 0) return "";
  const ms = Date.UTC(1899, 11, 30) + Math.round(num * 86400) * 1000;
  const d = new Date(ms);
  return (
    `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ` +
    `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`
  );
}

export function normalizeExcelTimestamp(val) {
  if (val === null || val === undefined || val === "") return "";
  if (typeof val === "number" || /^\d+(?:\.\d+)?$/.test(String(val).trim())) {
    return excelSerialToWibTimestamp(Number(val));
  }
  const str = String(val).trim();
  const key = toDateKey(str);
  return key ? buildLocalTimestamp(key, str) : str;
}

export function normalizeExcelDateKey(val) {
  if (val === null || val === undefined || val === "") return "";
  if (typeof val === "number" || /^\d+(?:\.\d+)?$/.test(String(val).trim())) {
    return excelSerialToWibTimestamp(Number(val)).slice(0, 10);
  }
  return toDateKey(val);
}

export function normalizeExcelDeleted(val) {
  if (val === true || val === 1) return true;
  const s = String(val ?? "")
    .trim()
    .toUpperCase();
  return s === "1" || s === "TRUE" || s === "YA" || s === "YES";
}

export async function parseTataCellWorkbook(
  input,
  inflateRaw = inflateRawBrowser,
) {
  const entries = await readZipEntries(input, inflateRaw);
  const workbookXml = await entries.get("xl/workbook.xml")?.();
  const relsXml = await entries.get("xl/_rels/workbook.xml.rels")?.();
  if (!workbookXml || !relsXml) {
    throw new Error("Struktur workbook OOXML tidak lengkap di file .xlsx.");
  }

  const relMap = new Map();
  const relRe = /<Relationship\b([^>]*?)\/>/g;
  let rm;
  while ((rm = relRe.exec(relsXml))) {
    const id = getAttr(rm[1], "Id");
    const target = getAttr(rm[1], "Target").replace(/^\/+/, "");
    relMap.set(id, target.startsWith("xl/") ? target : `xl/${target}`);
  }

  const sheetPaths = new Map();
  const sheetRe = /<sheet\b([^>]*?)\/>/g;
  let sm;
  while ((sm = sheetRe.exec(workbookXml))) {
    const name = getAttr(sm[1], "name").trim().toUpperCase();
    const rId = getAttr(sm[1], "r:id");
    const path = relMap.get(rId);
    if (name && path) sheetPaths.set(name, path);
  }

  const ssXml = await entries.get("xl/sharedStrings.xml")?.();
  const sharedStrings = parseSharedStrings(ssXml);

  const readSheet = async (name) => {
    const path = sheetPaths.get(name);
    if (!path || !entries.has(path)) return [];
    const xml = await entries.get(path)();
    return rowsToObjects(parseWorksheetRows(xml, sharedStrings));
  };

  const master = (await readSheet("MASTER"))
    .filter((r) => r.TIPE && r.KODE)
    .map((r) => ({
      tipe: String(r.TIPE).trim(),
      kode: String(r.KODE).trim(),
      nama_nilai: String(r.NAMA_NILAI || "").trim(),
      kategori: String(r.KATEGORI || "").trim(),
      aktif: String(r.AKTIF || "YA").trim(),
      catatan: String(r.CATATAN || "").trim(),
    }));

  const transaksi = (await readSheet("TRANSAKSI"))
    .filter((r) => r.ID_TRANSAKSI)
    .map((r) => {
      const feeCash = toSafeNumber(r.FEE_CASH);
      const feeSaldo = toSafeNumber(r.FEE_SALDO);
      return {
        id_transaksi: String(r.ID_TRANSAKSI).trim(),
        timestamp: normalizeExcelTimestamp(r.TIMESTAMP),
        nama_layanan: String(r.NAMA_LAYANAN || "").trim(),
        nama_sumber: String(r.NAMA_SUMBER || "").trim(),
        nama_pelanggan: String(r.NAMA_PELANGGAN || "Umum").trim() || "Umum",
        nomor_tujuan: String(r.NOMOR_TUJUAN || "").trim(),
        nominal_produk: toSafeNumber(r.NOMINAL_PRODUK),
        arah_mutasi: String(r.ARAH_MUTASI || "KELUAR_SALDO").trim(),
        mutasi_cash: toSafeNumber(r.MUTASI_CASH),
        mutasi_saldo: toSafeNumber(r.MUTASI_SALDO),
        fee_cash: feeCash,
        fee_saldo: feeSaldo,
        total_fee:
          r.TOTAL_FEE !== "" && r.TOTAL_FEE !== undefined
            ? toSafeNumber(r.TOTAL_FEE)
            : feeCash + feeSaldo,
        status_bayar: String(r.STATUS_BAYAR || "LUNAS")
          .trim()
          .toUpperCase(),
        id_bon: String(r.ID_BON || "").trim(),
        catatan: String(r.CATATAN || "").trim(),
        dihapus: normalizeExcelDeleted(r.DIHAPUS),
      };
    });

  const mutasi_kas = (await readSheet("MUTASI_KAS"))
    .filter((r) => r.ID_MUTASI)
    .map((r) => ({
      id_mutasi: String(r.ID_MUTASI).trim(),
      timestamp: normalizeExcelTimestamp(r.TIMESTAMP),
      jenis_aset:
        String(r.JENIS_ASET || "")
          .trim()
          .toUpperCase() === "SALDO"
          ? "SALDO"
          : "CASH",
      kategori_mutasi: String(r.KATEGORI_MUTASI || "LAINNYA")
        .trim()
        .toUpperCase(),
      nominal_mutasi: toSafeNumber(r.NOMINAL_MUTASI),
      keterangan: String(r.KETERANGAN || "").trim(),
      referensi_id: String(r.REFERENSI_ID || "").trim(),
      dihapus: normalizeExcelDeleted(r.DIHAPUS),
    }));

  const bon = (await readSheet("BON"))
    .filter((r) => r.ID_BON)
    .map((r) => {
      const tagihan = toSafeNumber(r.NOMINAL_TAGIHAN);
      const dibayar = toSafeNumber(r.TOTAL_DIBAYAR);
      const sisa =
        r.SISA_TAGIHAN !== "" && r.SISA_TAGIHAN !== undefined
          ? toSafeNumber(r.SISA_TAGIHAN)
          : Math.max(0, tagihan - dibayar);
      const status =
        String(r.STATUS_BON || "")
          .trim()
          .toUpperCase() ||
        (sisa === 0 ? "LUNAS" : dibayar > 0 ? "SEBAGIAN" : "BELUM_LUNAS");
      return {
        id_bon: String(r.ID_BON).trim(),
        nama_pelanggan: String(r.NAMA_PELANGGAN || "").trim(),
        nomor_telepon: String(r.NOMOR_TELEPON || "").trim(),
        id_transaksi: String(r.ID_TRANSAKSI || "").trim(),
        tanggal_bon: normalizeExcelDateKey(r.TANGGAL_BON),
        jatuh_tempo: normalizeExcelDateKey(r.JATUH_TEMPO),
        nominal_tagihan: tagihan,
        total_dibayar: dibayar,
        sisa_tagihan: sisa,
        status_bon: status,
        catatan: String(r.CATATAN || "").trim(),
        dihapus: normalizeExcelDeleted(r.DIHAPUS),
      };
    });

  const pembayaran_bon = (await readSheet("PEMBAYARAN_BON"))
    .filter((r) => r.ID_PEMBAYARAN)
    .map((r) => ({
      id_pembayaran: String(r.ID_PEMBAYARAN).trim(),
      id_bon: String(r.ID_BON || "").trim(),
      timestamp: normalizeExcelTimestamp(r.TIMESTAMP),
      nominal_bayar: toSafeNumber(r.NOMINAL_BAYAR),
      metode_bayar:
        String(r.METODE_BAYAR || "")
          .trim()
          .toUpperCase() === "SALDO"
          ? "SALDO"
          : "CASH",
      catatan: String(r.CATATAN || "").trim(),
      dihapus: normalizeExcelDeleted(r.DIHAPUS),
    }));

  const data_nomor = (await readSheet("DATA_NOMOR"))
    .filter((r) => r.ID_NOMOR)
    .map((r) => ({
      id_nomor: String(r.ID_NOMOR).trim(),
      nama_pemilik: String(r.NAMA_PEMILIK || "").trim(),
      jenis_nomor: String(r.JENIS_NOMOR || "").trim(),
      penyedia_bank: String(r.PENYEDIA_BANK || "").trim(),
      nomor_tujuan: String(r.NOMOR_TUJUAN || "").trim(),
      catatan: String(r.CATATAN || "").trim(),
      dihapus: normalizeExcelDeleted(r.DIHAPUS),
    }));

  const expectedRingkasan = {};
  for (const row of await readSheet("RINGKASAN")) {
    const key = String(row.INDIKATOR || "")
      .trim()
      .toUpperCase();
    if (key) expectedRingkasan[key] = toSafeNumber(row.NILAI);
  }

  // Snapshot view in UPPERCASE format for direct comparison via recomputeRingkasanFromLists().
  const snapshot = {
    master: master.map((m) => ({
      TIPE: m.tipe,
      KODE: m.kode,
      NAMA_NILAI: m.nama_nilai,
      KATEGORI: m.kategori,
      AKTIF: m.aktif,
      CATATAN: m.catatan,
    })),
    transaksi: transaksi.map((t) => ({
      ID_TRANSAKSI: t.id_transaksi,
      TIMESTAMP: t.timestamp,
      NAMA_LAYANAN: t.nama_layanan,
      NAMA_SUMBER: t.nama_sumber,
      NAMA_PELANGGAN: t.nama_pelanggan,
      NOMOR_TUJUAN: t.nomor_tujuan,
      NOMINAL_PRODUK: t.nominal_produk,
      ARAH_MUTASI: t.arah_mutasi,
      MUTASI_CASH: t.mutasi_cash,
      MUTASI_SALDO: t.mutasi_saldo,
      FEE_CASH: t.fee_cash,
      FEE_SALDO: t.fee_saldo,
      TOTAL_FEE: t.total_fee,
      STATUS_BAYAR: t.status_bayar,
      ID_BON: t.id_bon,
      CATATAN: t.catatan,
      DIHAPUS: t.dihapus ? "YA" : "TIDAK",
    })),
    mutasi_kas: mutasi_kas.map((m) => ({
      ID_MUTASI: m.id_mutasi,
      TIMESTAMP: m.timestamp,
      JENIS_ASET: m.jenis_aset,
      KATEGORI_MUTASI: m.kategori_mutasi,
      NOMINAL_MUTASI: m.nominal_mutasi,
      KETERANGAN: m.keterangan,
      REFERENSI_ID: m.referensi_id,
      DIHAPUS: m.dihapus ? "YA" : "TIDAK",
    })),
    bon: bon.map((b) => ({
      ID_BON: b.id_bon,
      NAMA_PELANGGAN: b.nama_pelanggan,
      NOMOR_TELEPON: b.nomor_telepon,
      ID_TRANSAKSI: b.id_transaksi,
      TANGGAL_BON: b.tanggal_bon,
      JATUH_TEMPO: b.jatuh_tempo,
      NOMINAL_TAGIHAN: b.nominal_tagihan,
      TOTAL_DIBAYAR: b.total_dibayar,
      SISA_TAGIHAN: b.sisa_tagihan,
      STATUS_BON: b.status_bon,
      CATATAN: b.catatan,
      DIHAPUS: b.dihapus ? "YA" : "TIDAK",
    })),
    pembayaran_bon: pembayaran_bon.map((p) => ({
      ID_PEMBAYARAN: p.id_pembayaran,
      ID_BON: p.id_bon,
      TIMESTAMP: p.timestamp,
      NOMINAL_BAYAR: p.nominal_bayar,
      METODE_BAYAR: p.metode_bayar,
      CATATAN: p.catatan,
      DIHAPUS: p.dihapus ? "YA" : "TIDAK",
    })),
    data_nomor: data_nomor.map((n) => ({
      ID_NOMOR: n.id_nomor,
      NAMA_PEMILIK: n.nama_pemilik,
      JENIS_NOMOR: n.jenis_nomor,
      PENYEDIA_BANK: n.penyedia_bank,
      NOMOR_TUJUAN: n.nomor_tujuan,
      CATATAN: n.catatan,
      DIHAPUS: n.dihapus ? "YA" : "TIDAK",
    })),
  };

  return {
    tables: {
      master,
      transaksi,
      mutasi_kas,
      bon,
      pembayaran_bon,
      data_nomor,
    },
    snapshot,
    expectedRingkasan,
  };
}
