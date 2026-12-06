-- ============================================================================
-- TATA CELL POS & Pembukuan Konter - Supabase PostgreSQL Schema
-- Migrated from 7-Sheet Google Apps Script (2.3.0-hardened)
-- Accounting Contract:
--   SALDO CASH    = SUM(mutasi_kas[CASH])  + SUM(transaksi.mutasi_cash)  + SUM(transaksi.fee_cash)
--   SALDO DIGITAL = SUM(mutasi_kas[SALDO]) + SUM(transaksi.mutasi_saldo) + SUM(transaksi.fee_saldo)
--   TOTAL FEE     = SUM(transaksi.fee_cash) + SUM(transaksi.fee_saldo)
--   TOTAL PIUTANG = SUM(bon.sisa_tagihan)
-- ============================================================================

-- 1. TABLES ------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.master (
  tipe       TEXT NOT NULL,
  kode       TEXT NOT NULL,
  nama_nilai TEXT NOT NULL,
  kategori   TEXT NOT NULL DEFAULT '',
  aktif      TEXT NOT NULL DEFAULT 'YA',
  catatan    TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (tipe, kode)
);

CREATE TABLE IF NOT EXISTS public.transaksi (
  id_transaksi   TEXT PRIMARY KEY,
  "timestamp"    TEXT NOT NULL,
  nama_layanan   TEXT NOT NULL,
  nama_sumber    TEXT NOT NULL DEFAULT '',
  nama_pelanggan TEXT NOT NULL DEFAULT 'Umum',
  nomor_tujuan   TEXT NOT NULL DEFAULT '',
  nominal_produk NUMERIC NOT NULL DEFAULT 0,
  arah_mutasi    TEXT NOT NULL DEFAULT 'KELUAR_SALDO',
  mutasi_cash    NUMERIC NOT NULL DEFAULT 0,
  mutasi_saldo   NUMERIC NOT NULL DEFAULT 0,
  fee_cash       NUMERIC NOT NULL DEFAULT 0,
  fee_saldo      NUMERIC NOT NULL DEFAULT 0,
  total_fee      NUMERIC NOT NULL DEFAULT 0,
  status_bayar   TEXT NOT NULL DEFAULT 'LUNAS',
  id_bon         TEXT NOT NULL DEFAULT '',
  catatan        TEXT NOT NULL DEFAULT '',
  dihapus        BOOLEAN NOT NULL DEFAULT FALSE,
  CONSTRAINT chk_transaksi_status_bayar CHECK (status_bayar IN ('LUNAS', 'BON')),
  CONSTRAINT chk_transaksi_non_negative CHECK (nominal_produk >= 0 AND fee_cash >= 0 AND fee_saldo >= 0),
  CONSTRAINT chk_transaksi_ts_format CHECK ("timestamp" ~ '^\d{4}-\d{2}-\d{2}')
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.transaksi'::regclass
      AND conname = 'chk_transaksi_status_bayar'
  ) THEN
    ALTER TABLE public.transaksi
      ADD CONSTRAINT chk_transaksi_status_bayar CHECK (status_bayar IN ('LUNAS', 'BON'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.transaksi'::regclass
      AND conname = 'chk_transaksi_non_negative'
  ) THEN
    ALTER TABLE public.transaksi
      ADD CONSTRAINT chk_transaksi_non_negative CHECK (nominal_produk >= 0 AND fee_cash >= 0 AND fee_saldo >= 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.transaksi'::regclass
      AND conname = 'chk_transaksi_ts_format'
  ) THEN
    ALTER TABLE public.transaksi
      ADD CONSTRAINT chk_transaksi_ts_format CHECK ("timestamp" ~ '^\d{4}-\d{2}-\d{2}');
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.mutasi_kas (
  id_mutasi       TEXT PRIMARY KEY,
  "timestamp"     TEXT NOT NULL,
  jenis_aset      TEXT NOT NULL CHECK (jenis_aset IN ('CASH', 'SALDO')),
  kategori_mutasi TEXT NOT NULL,
  nominal_mutasi  NUMERIC NOT NULL DEFAULT 0,
  keterangan      TEXT NOT NULL DEFAULT '',
  referensi_id    TEXT NOT NULL DEFAULT '',
  dihapus         BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS public.bon (
  id_bon          TEXT PRIMARY KEY,
  nama_pelanggan  TEXT NOT NULL,
  nomor_telepon   TEXT NOT NULL DEFAULT '',
  id_transaksi    TEXT NOT NULL DEFAULT '',
  tanggal_bon     TEXT NOT NULL DEFAULT '',
  jatuh_tempo     TEXT NOT NULL DEFAULT '',
  nominal_tagihan NUMERIC NOT NULL DEFAULT 0,
  total_dibayar   NUMERIC NOT NULL DEFAULT 0,
  sisa_tagihan    NUMERIC NOT NULL DEFAULT 0,
  status_bon      TEXT NOT NULL DEFAULT 'BELUM_LUNAS' CHECK (status_bon IN ('BELUM_LUNAS', 'SEBAGIAN', 'LUNAS')),
  catatan         TEXT NOT NULL DEFAULT '',
  dihapus         BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS public.pembayaran_bon (
  id_pembayaran TEXT PRIMARY KEY,
  id_bon        TEXT NOT NULL,
  "timestamp"   TEXT NOT NULL,
  nominal_bayar NUMERIC NOT NULL DEFAULT 0,
  metode_bayar  TEXT NOT NULL CHECK (metode_bayar IN ('CASH', 'SALDO')),
  catatan       TEXT NOT NULL DEFAULT '',
  dihapus       BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS public.data_nomor (
  id_nomor      TEXT PRIMARY KEY,
  nama_pemilik  TEXT NOT NULL,
  jenis_nomor   TEXT NOT NULL DEFAULT '',
  penyedia_bank TEXT NOT NULL DEFAULT '',
  nomor_tujuan  TEXT NOT NULL,
  catatan       TEXT NOT NULL DEFAULT '',
  dihapus       BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS public.backup_logs (
  id_backup        TEXT PRIMARY KEY,
  periode          TEXT NOT NULL,
  tipe_backup      TEXT NOT NULL CHECK (tipe_backup IN ('AUTO_MONTHLY', 'MANUAL')),
  jumlah_transaksi INTEGER NOT NULL DEFAULT 0,
  jumlah_mutasi    INTEGER NOT NULL DEFAULT 0,
  jumlah_bon       INTEGER NOT NULL DEFAULT 0,
  ringkasan        JSONB NOT NULL DEFAULT '{}'::jsonb,
  snapshot_data    JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. PARTIAL INDEXES ---------------------------------------------------------

CREATE INDEX IF NOT EXISTS idx_transaksi_active_ts
  ON public.transaksi ("timestamp" DESC, id_transaksi DESC)
  WHERE NOT dihapus;

CREATE INDEX IF NOT EXISTS idx_transaksi_id_bon
  ON public.transaksi (id_bon)
  WHERE id_bon <> '' AND NOT dihapus;

CREATE INDEX IF NOT EXISTS idx_mutasi_kas_active_ts
  ON public.mutasi_kas ("timestamp" DESC, id_mutasi DESC)
  WHERE NOT dihapus;

CREATE INDEX IF NOT EXISTS idx_mutasi_kas_ref_id
  ON public.mutasi_kas (referensi_id)
  WHERE referensi_id <> '' AND NOT dihapus;

CREATE INDEX IF NOT EXISTS idx_bon_active_date
  ON public.bon (tanggal_bon DESC, id_bon)
  WHERE NOT dihapus;

CREATE INDEX IF NOT EXISTS idx_bon_id_transaksi
  ON public.bon (id_transaksi)
  WHERE id_transaksi <> '' AND NOT dihapus;

CREATE INDEX IF NOT EXISTS idx_pembayaran_bon_active_ts
  ON public.pembayaran_bon ("timestamp" DESC, id_pembayaran DESC)
  WHERE NOT dihapus;

CREATE INDEX IF NOT EXISTS idx_pembayaran_bon_id_bon
  ON public.pembayaran_bon (id_bon)
  WHERE NOT dihapus;

CREATE INDEX IF NOT EXISTS idx_data_nomor_active_owner
  ON public.data_nomor (nama_pemilik)
  WHERE NOT dihapus;

CREATE INDEX IF NOT EXISTS idx_backup_logs_created_at
  ON public.backup_logs (created_at DESC);

-- 3. VIEW: v_ringkasan -------------------------------------------------------

CREATE OR REPLACE VIEW public.v_ringkasan
WITH (security_invoker = true) AS
WITH m AS (
  SELECT
    COALESCE(SUM(CASE WHEN jenis_aset = 'CASH'  THEN nominal_mutasi ELSE 0 END), 0) AS cash_mut,
    COALESCE(SUM(CASE WHEN jenis_aset = 'SALDO' THEN nominal_mutasi ELSE 0 END), 0) AS saldo_mut
  FROM public.mutasi_kas
  WHERE NOT dihapus
),
t AS (
  SELECT
    COALESCE(SUM(mutasi_cash), 0)    AS cash_trx,
    COALESCE(SUM(mutasi_saldo), 0)   AS saldo_trx,
    COALESCE(SUM(nominal_produk), 0) AS omzet,
    COALESCE(SUM(fee_cash), 0)       AS fee_cash,
    COALESCE(SUM(fee_saldo), 0)      AS fee_saldo,
    COUNT(*)::INTEGER                AS jml_trx
  FROM public.transaksi
  WHERE NOT dihapus
),
b AS (
  SELECT
    COALESCE(SUM(sisa_tagihan), 0) AS piutang
  FROM public.bon
  WHERE NOT dihapus
)
SELECT
  (m.cash_mut  + t.cash_trx  + t.fee_cash)  AS saldo_cash,
  (m.saldo_mut + t.saldo_trx + t.fee_saldo) AS saldo_digital,
  t.omzet                                   AS total_omzet,
  t.fee_cash                                AS total_fee_cash,
  t.fee_saldo                               AS total_fee_saldo,
  (t.fee_cash + t.fee_saldo)                AS total_pendapatan_fee,
  b.piutang                                 AS total_piutang,
  t.jml_trx                                 AS jumlah_transaksi
FROM m, t, b;

-- 4. RPC FUNCTIONS -----------------------------------------------------------

CREATE OR REPLACE FUNCTION public.get_ringkasan_json()
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'SALDO CASH SAAT INI',   COALESCE(saldo_cash, 0),
    'SALDO DIGITAL SAAT INI',COALESCE(saldo_digital, 0),
    'TOTAL OMZET NOMINAL',   COALESCE(total_omzet, 0),
    'TOTAL FEE CASH',        COALESCE(total_fee_cash, 0),
    'TOTAL FEE SALDO',       COALESCE(total_fee_saldo, 0),
    'TOTAL PENDAPATAN FEE',  COALESCE(total_pendapatan_fee, 0),
    'TOTAL PIUTANG TERSISA', COALESCE(total_piutang, 0),
    'JUMLAH TRANSAKSI',      COALESCE(jumlah_transaksi, 0)
  )
  FROM public.v_ringkasan;
$$;

CREATE OR REPLACE FUNCTION public.rpc_bootstrap(p_limit_tx INTEGER DEFAULT 500)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_master        JSONB;
  v_transaksi     JSONB;
  v_mutasi_kas    JSONB;
  v_bon           JSONB;
  v_pembayaran    JSONB;
  v_data_nomor    JSONB;
BEGIN
  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'TIPE',       m.tipe,
      'KODE',       m.kode,
      'NAMA_NILAI', m.nama_nilai,
      'KATEGORI',   m.kategori,
      'AKTIF',      m.aktif,
      'CATATAN',    m.catatan
    ) ORDER BY m.tipe, m.kode
  ), '[]'::jsonb)
  INTO v_master
  FROM public.master m;

  IF p_limit_tx IS NULL OR p_limit_tx <= 0 THEN
    SELECT COALESCE(jsonb_agg(row_json), '[]'::jsonb)
    INTO v_transaksi
    FROM (
      SELECT jsonb_build_object(
        'ID_TRANSAKSI',   t.id_transaksi,
        'TIMESTAMP',      t."timestamp",
        'NAMA_LAYANAN',   t.nama_layanan,
        'NAMA_SUMBER',    t.nama_sumber,
        'NAMA_PELANGGAN', t.nama_pelanggan,
        'NOMOR_TUJUAN',   t.nomor_tujuan,
        'NOMINAL_PRODUK', t.nominal_produk,
        'ARAH_MUTASI',    t.arah_mutasi,
        'MUTASI_CASH',    t.mutasi_cash,
        'MUTASI_SALDO',   t.mutasi_saldo,
        'FEE_CASH',       t.fee_cash,
        'FEE_SALDO',      t.fee_saldo,
        'TOTAL_FEE',      t.total_fee,
        'STATUS_BAYAR',   t.status_bayar,
        'ID_BON',         t.id_bon,
        'CATATAN',        t.catatan,
        'DIHAPUS',        'TIDAK'
      ) AS row_json
      FROM public.transaksi t
      WHERE NOT t.dihapus
      ORDER BY t."timestamp" DESC, t.id_transaksi DESC
    ) q;
  ELSE
    SELECT COALESCE(jsonb_agg(row_json), '[]'::jsonb)
    INTO v_transaksi
    FROM (
      SELECT jsonb_build_object(
        'ID_TRANSAKSI',   t.id_transaksi,
        'TIMESTAMP',      t."timestamp",
        'NAMA_LAYANAN',   t.nama_layanan,
        'NAMA_SUMBER',    t.nama_sumber,
        'NAMA_PELANGGAN', t.nama_pelanggan,
        'NOMOR_TUJUAN',   t.nomor_tujuan,
        'NOMINAL_PRODUK', t.nominal_produk,
        'ARAH_MUTASI',    t.arah_mutasi,
        'MUTASI_CASH',    t.mutasi_cash,
        'MUTASI_SALDO',   t.mutasi_saldo,
        'FEE_CASH',       t.fee_cash,
        'FEE_SALDO',      t.fee_saldo,
        'TOTAL_FEE',      t.total_fee,
        'STATUS_BAYAR',   t.status_bayar,
        'ID_BON',         t.id_bon,
        'CATATAN',        t.catatan,
        'DIHAPUS',        'TIDAK'
      ) AS row_json
      FROM public.transaksi t
      WHERE NOT t.dihapus
      ORDER BY t."timestamp" DESC, t.id_transaksi DESC
      LIMIT p_limit_tx
    ) q;
  END IF;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'ID_MUTASI',       mk.id_mutasi,
      'TIMESTAMP',       mk."timestamp",
      'JENIS_ASET',      mk.jenis_aset,
      'KATEGORI_MUTASI', mk.kategori_mutasi,
      'NOMINAL_MUTASI',  mk.nominal_mutasi,
      'KETERANGAN',      mk.keterangan,
      'REFERENSI_ID',    mk.referensi_id,
      'DIHAPUS',         'TIDAK'
    ) ORDER BY mk."timestamp" DESC, mk.id_mutasi DESC
  ), '[]'::jsonb)
  INTO v_mutasi_kas
  FROM public.mutasi_kas mk
  WHERE NOT mk.dihapus;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'ID_BON',          b.id_bon,
      'NAMA_PELANGGAN',  b.nama_pelanggan,
      'NOMOR_TELEPON',   b.nomor_telepon,
      'ID_TRANSAKSI',    b.id_transaksi,
      'TANGGAL_BON',     b.tanggal_bon,
      'JATUH_TEMPO',     b.jatuh_tempo,
      'NOMINAL_TAGIHAN', b.nominal_tagihan,
      'TOTAL_DIBAYAR',   b.total_dibayar,
      'SISA_TAGIHAN',    b.sisa_tagihan,
      'STATUS_BON',      b.status_bon,
      'CATATAN',         b.catatan,
      'DIHAPUS',         'TIDAK'
    ) ORDER BY b.tanggal_bon DESC, b.id_bon DESC
  ), '[]'::jsonb)
  INTO v_bon
  FROM public.bon b
  WHERE NOT b.dihapus;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'ID_PEMBAYARAN', p.id_pembayaran,
      'ID_BON',        p.id_bon,
      'TIMESTAMP',     p."timestamp",
      'NOMINAL_BAYAR', p.nominal_bayar,
      'METODE_BAYAR',  p.metode_bayar,
      'CATATAN',       p.catatan,
      'DIHAPUS',       'TIDAK'
    ) ORDER BY p."timestamp" DESC, p.id_pembayaran DESC
  ), '[]'::jsonb)
  INTO v_pembayaran
  FROM public.pembayaran_bon p
  WHERE NOT p.dihapus;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'ID_NOMOR',      n.id_nomor,
      'NAMA_PEMILIK',  n.nama_pemilik,
      'JENIS_NOMOR',   n.jenis_nomor,
      'PENYEDIA_BANK', n.penyedia_bank,
      'NOMOR_TUJUAN',  n.nomor_tujuan,
      'CATATAN',       n.catatan,
      'DIHAPUS',       'TIDAK'
    ) ORDER BY n.nama_pemilik ASC, n.id_nomor ASC
  ), '[]'::jsonb)
  INTO v_data_nomor
  FROM public.data_nomor n
  WHERE NOT n.dihapus;

  RETURN jsonb_build_object(
    'master',         v_master,
    'transaksi',      v_transaksi,
    'mutasi_kas',     v_mutasi_kas,
    'bon',            v_bon,
    'pembayaran_bon', v_pembayaran,
    'data_nomor',     v_data_nomor,
    'ringkasan',      public.get_ringkasan_json()
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_add_transaksi(p_data JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_id_trx       TEXT := COALESCE(NULLIF(TRIM(p_data->>'id_transaksi'), ''), 'TRX-' || (extract(epoch from now()) * 1000)::bigint::text);
  v_ts           TEXT := COALESCE(NULLIF(TRIM(p_data->>'timestamp'), ''), to_char(now() AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD HH24:MI:SS'));
  v_layanan      TEXT := COALESCE(TRIM(p_data->>'nama_layanan'), '');
  v_sumber       TEXT := COALESCE(TRIM(p_data->>'nama_sumber'), '');
  v_pelanggan    TEXT := COALESCE(NULLIF(TRIM(p_data->>'nama_pelanggan'), ''), 'Umum');
  v_nomor        TEXT := COALESCE(TRIM(p_data->>'nomor_tujuan'), '');
  v_nominal      NUMERIC := COALESCE((p_data->>'nominal_produk')::NUMERIC, 0);
  v_arah         TEXT := COALESCE(NULLIF(TRIM(p_data->>'arah_mutasi'), ''), 'KELUAR_SALDO');
  v_status       TEXT := UPPER(COALESCE(NULLIF(TRIM(p_data->>'status_bayar'), ''), 'LUNAS'));
  v_is_bon       BOOLEAN := (v_status = 'BON');
  v_mut_cash     NUMERIC := CASE WHEN v_is_bon THEN 0 ELSE COALESCE((p_data->>'mutasi_cash')::NUMERIC, 0) END;
  v_mut_saldo    NUMERIC := COALESCE((p_data->>'mutasi_saldo')::NUMERIC, 0);
  v_fee_cash     NUMERIC := CASE WHEN v_is_bon THEN 0 ELSE GREATEST(0, COALESCE((p_data->>'fee_cash')::NUMERIC, 0)) END;
  v_fee_saldo    NUMERIC := CASE WHEN v_is_bon THEN 0 ELSE GREATEST(0, COALESCE((p_data->>'fee_saldo')::NUMERIC, 0)) END;
  v_total_fee    NUMERIC := v_fee_cash + v_fee_saldo;
  v_id_bon       TEXT := CASE WHEN v_is_bon THEN COALESCE(NULLIF(TRIM(p_data->>'id_bon'), ''), 'BON-' || replace(v_id_trx, 'TRX-', '')) ELSE '' END;
  v_tagihan      NUMERIC;
  v_catatan      TEXT := COALESCE(TRIM(p_data->>'catatan'), '');
  v_exists       BOOLEAN;
BEGIN
  IF v_layanan = '' THEN
    RAISE EXCEPTION 'nama_layanan wajib diisi.';
  END IF;

  SELECT EXISTS(SELECT 1 FROM public.transaksi WHERE id_transaksi = v_id_trx) INTO v_exists;
  IF v_exists THEN
    RETURN jsonb_build_object(
      'ok', true,
      'id_transaksi', v_id_trx,
      'id_bon', v_id_bon,
      'ringkasan', public.get_ringkasan_json()
    );
  END IF;

  INSERT INTO public.transaksi (
    id_transaksi, "timestamp", nama_layanan, nama_sumber, nama_pelanggan,
    nomor_tujuan, nominal_produk, arah_mutasi, mutasi_cash, mutasi_saldo,
    fee_cash, fee_saldo, total_fee, status_bayar, id_bon, catatan, dihapus
  ) VALUES (
    v_id_trx, v_ts, v_layanan, v_sumber, v_pelanggan,
    v_nomor, v_nominal, v_arah, v_mut_cash, v_mut_saldo,
    v_fee_cash, v_fee_saldo, v_total_fee, v_status, v_id_bon, v_catatan, FALSE
  );

  IF v_is_bon THEN
    v_tagihan := GREATEST(0, COALESCE(NULLIF((p_data->>'nominal_tagihan')::NUMERIC, 0), v_nominal));
    INSERT INTO public.bon (
      id_bon, nama_pelanggan, nomor_telepon, id_transaksi, tanggal_bon,
      jatuh_tempo, nominal_tagihan, total_dibayar, sisa_tagihan, status_bon, catatan, dihapus
    ) VALUES (
      v_id_bon, v_pelanggan, v_nomor, v_id_trx, LEFT(v_ts, 10),
      COALESCE(TRIM(p_data->>'jatuh_tempo'), ''), v_tagihan, 0, v_tagihan, 'BELUM_LUNAS', v_catatan, FALSE
    )
    ON CONFLICT (id_bon) DO NOTHING;
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'id_transaksi', v_id_trx,
    'id_bon', v_id_bon,
    'ringkasan', public.get_ringkasan_json()
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_update_transaksi(p_data JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_id_trx      TEXT := TRIM(COALESCE(p_data->>'id_transaksi', ''));
  v_old_trx     public.transaksi%ROWTYPE;
  v_linked_bon  public.bon%ROWTYPE;
  v_status      TEXT := UPPER(COALESCE(NULLIF(TRIM(p_data->>'status_bayar'), ''), 'LUNAS'));
  v_is_bon      BOOLEAN := (v_status = 'BON');
  v_ts          TEXT;
  v_nominal     NUMERIC;
  v_mut_cash    NUMERIC;
  v_mut_saldo   NUMERIC;
  v_fee_cash    NUMERIC;
  v_fee_saldo   NUMERIC;
  v_total_fee   NUMERIC;
  v_bon_id      TEXT := '';
  v_tagihan     NUMERIC;
  v_dibayar     NUMERIC;
  v_sisa        NUMERIC;
  v_pay_ids     TEXT[];
BEGIN
  IF v_id_trx = '' THEN
    RAISE EXCEPTION 'id_transaksi wajib diisi.';
  END IF;

  SELECT * INTO v_old_trx FROM public.transaksi WHERE id_transaksi = v_id_trx AND NOT dihapus;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Transaksi % tidak ditemukan atau sudah dihapus.', v_id_trx;
  END IF;

  SELECT * INTO v_linked_bon
  FROM public.bon
  WHERE NOT dihapus
    AND (id_transaksi = v_id_trx OR (v_old_trx.id_bon <> '' AND id_bon = v_old_trx.id_bon))
  LIMIT 1;

  v_ts        := COALESCE(NULLIF(TRIM(p_data->>'timestamp'), ''), v_old_trx."timestamp");
  v_nominal   := COALESCE((p_data->>'nominal_produk')::NUMERIC, v_old_trx.nominal_produk);
  v_mut_cash  := CASE WHEN v_is_bon THEN 0 ELSE COALESCE((p_data->>'mutasi_cash')::NUMERIC, v_old_trx.mutasi_cash) END;
  v_mut_saldo := COALESCE((p_data->>'mutasi_saldo')::NUMERIC, v_old_trx.mutasi_saldo);
  v_fee_cash  := CASE WHEN v_is_bon THEN 0 ELSE GREATEST(0, COALESCE((p_data->>'fee_cash')::NUMERIC, v_old_trx.fee_cash)) END;
  v_fee_saldo := CASE WHEN v_is_bon THEN 0 ELSE GREATEST(0, COALESCE((p_data->>'fee_saldo')::NUMERIC, v_old_trx.fee_saldo)) END;
  v_total_fee := v_fee_cash + v_fee_saldo;

  IF v_is_bon THEN
    v_bon_id := COALESCE(NULLIF(v_old_trx.id_bon, ''), NULLIF(v_linked_bon.id_bon, ''), 'BON-' || replace(v_id_trx, 'TRX-', ''));
  END IF;

  UPDATE public.transaksi SET
    "timestamp"    = v_ts,
    nama_layanan   = COALESCE(NULLIF(TRIM(p_data->>'nama_layanan'), ''), nama_layanan),
    nama_sumber    = COALESCE(p_data->>'nama_sumber', nama_sumber),
    nama_pelanggan = COALESCE(NULLIF(TRIM(p_data->>'nama_pelanggan'), ''), 'Umum'),
    nomor_tujuan   = COALESCE(p_data->>'nomor_tujuan', ''),
    nominal_produk = v_nominal,
    arah_mutasi    = COALESCE(NULLIF(TRIM(p_data->>'arah_mutasi'), ''), arah_mutasi),
    mutasi_cash    = v_mut_cash,
    mutasi_saldo   = v_mut_saldo,
    fee_cash       = v_fee_cash,
    fee_saldo      = v_fee_saldo,
    total_fee      = v_total_fee,
    status_bayar   = v_status,
    id_bon         = v_bon_id,
    catatan        = COALESCE(p_data->>'catatan', '')
  WHERE id_transaksi = v_id_trx;

  IF v_is_bon THEN
    v_tagihan := GREATEST(0, COALESCE(NULLIF((p_data->>'nominal_tagihan')::NUMERIC, 0), v_nominal));
    IF v_linked_bon.id_bon IS NOT NULL THEN
      v_dibayar := COALESCE(v_linked_bon.total_dibayar, 0);
      v_sisa := GREATEST(0, v_tagihan - v_dibayar);
      UPDATE public.bon SET
        nama_pelanggan  = COALESCE(NULLIF(TRIM(p_data->>'nama_pelanggan'), ''), nama_pelanggan),
        nomor_telepon   = COALESCE(p_data->>'nomor_tujuan', nomor_telepon),
        tanggal_bon     = COALESCE(NULLIF(LEFT(v_ts, 10), ''), tanggal_bon),
        jatuh_tempo     = COALESCE(p_data->>'jatuh_tempo', jatuh_tempo),
        nominal_tagihan = v_tagihan,
        sisa_tagihan    = v_sisa,
        status_bon      = CASE WHEN v_sisa = 0 THEN 'LUNAS' WHEN v_dibayar > 0 THEN 'SEBAGIAN' ELSE 'BELUM_LUNAS' END,
        catatan         = COALESCE(p_data->>'catatan', catatan)
      WHERE id_bon = v_linked_bon.id_bon;
    ELSE
      INSERT INTO public.bon (
        id_bon, nama_pelanggan, nomor_telepon, id_transaksi, tanggal_bon,
        jatuh_tempo, nominal_tagihan, total_dibayar, sisa_tagihan, status_bon, catatan, dihapus
      ) VALUES (
        v_bon_id,
        COALESCE(NULLIF(TRIM(p_data->>'nama_pelanggan'), ''), 'Pelanggan'),
        COALESCE(p_data->>'nomor_tujuan', ''),
        v_id_trx,
        LEFT(v_ts, 10),
        COALESCE(p_data->>'jatuh_tempo', ''),
        v_tagihan, 0, v_tagihan, 'BELUM_LUNAS',
        COALESCE(p_data->>'catatan', ''),
        FALSE
      )
      ON CONFLICT (id_bon) DO UPDATE SET
        dihapus         = FALSE,
        nama_pelanggan  = EXCLUDED.nama_pelanggan,
        nomor_telepon   = EXCLUDED.nomor_telepon,
        tanggal_bon     = EXCLUDED.tanggal_bon,
        jatuh_tempo     = EXCLUDED.jatuh_tempo,
        nominal_tagihan = EXCLUDED.nominal_tagihan,
        sisa_tagihan    = GREATEST(0, EXCLUDED.nominal_tagihan - public.bon.total_dibayar),
        status_bon      = CASE
          WHEN GREATEST(0, EXCLUDED.nominal_tagihan - public.bon.total_dibayar) = 0 THEN 'LUNAS'
          WHEN public.bon.total_dibayar > 0 THEN 'SEBAGIAN'
          ELSE 'BELUM_LUNAS'
        END,
        catatan         = EXCLUDED.catatan;
    END IF;
  ELSIF v_linked_bon.id_bon IS NOT NULL THEN
    SELECT COALESCE(array_agg(id_pembayaran), ARRAY[]::TEXT[])
    INTO v_pay_ids
    FROM public.pembayaran_bon
    WHERE id_bon = v_linked_bon.id_bon AND NOT dihapus;

    UPDATE public.pembayaran_bon SET dihapus = TRUE WHERE id_bon = v_linked_bon.id_bon AND NOT dihapus;
    IF cardinality(v_pay_ids) > 0 THEN
      UPDATE public.mutasi_kas
      SET dihapus = TRUE
      WHERE NOT dihapus
        AND (
          referensi_id = ANY(v_pay_ids)
          OR id_mutasi = ANY(SELECT 'MTS-' || pid FROM unnest(v_pay_ids) AS pid)
        );
    END IF;
    UPDATE public.bon SET dihapus = TRUE WHERE id_bon = v_linked_bon.id_bon;
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'id_transaksi', v_id_trx,
    'ringkasan', public.get_ringkasan_json()
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_pay_bon(p_data JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_id_pay   TEXT := COALESCE(NULLIF(TRIM(p_data->>'id_pembayaran'), ''), 'PAY-' || (extract(epoch from now()) * 1000)::bigint::text);
  v_id_bon   TEXT := TRIM(COALESCE(p_data->>'id_bon', ''));
  v_ts       TEXT := COALESCE(NULLIF(TRIM(p_data->>'timestamp'), ''), to_char(now() AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD HH24:MI:SS'));
  v_bayar    NUMERIC := GREATEST(0, COALESCE((p_data->>'nominal_bayar')::NUMERIC, 0));
  v_metode   TEXT := CASE WHEN UPPER(COALESCE(p_data->>'metode_bayar', '')) = 'SALDO' THEN 'SALDO' ELSE 'CASH' END;
  v_catatan  TEXT := COALESCE(TRIM(p_data->>'catatan'), '');
  v_bon      public.bon%ROWTYPE;
  v_exists   BOOLEAN;
  v_dibayar  NUMERIC;
  v_sisa     NUMERIC;
BEGIN
  IF v_id_bon = '' THEN
    RAISE EXCEPTION 'id_bon wajib diisi.';
  END IF;
  IF v_bayar <= 0 THEN
    RAISE EXCEPTION 'nominal_bayar harus lebih dari 0.';
  END IF;

  SELECT EXISTS(SELECT 1 FROM public.pembayaran_bon WHERE id_pembayaran = v_id_pay) INTO v_exists;
  IF v_exists THEN
    RETURN jsonb_build_object(
      'ok', true,
      'id_pembayaran', v_id_pay,
      'ringkasan', public.get_ringkasan_json()
    );
  END IF;

  SELECT * INTO v_bon FROM public.bon WHERE id_bon = v_id_bon AND NOT dihapus;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Data Bon % tidak ditemukan atau sudah dihapus.', v_id_bon;
  END IF;
  IF v_bayar > COALESCE(v_bon.sisa_tagihan, 0) THEN
    RAISE EXCEPTION 'Nominal bayar (%) melebihi sisa tagihan (%).', v_bayar, COALESCE(v_bon.sisa_tagihan, 0)
      USING ERRCODE = '23514';
  END IF;

  INSERT INTO public.pembayaran_bon (
    id_pembayaran, id_bon, "timestamp", nominal_bayar, metode_bayar, catatan, dihapus
  ) VALUES (
    v_id_pay, v_id_bon, v_ts, v_bayar, v_metode, v_catatan, FALSE
  );

  INSERT INTO public.mutasi_kas (
    id_mutasi, "timestamp", jenis_aset, kategori_mutasi, nominal_mutasi, keterangan, referensi_id, dihapus
  ) VALUES (
    'MTS-' || v_id_pay, v_ts, v_metode, 'PEMBAYARAN_BON', v_bayar,
    COALESCE(NULLIF(v_catatan, ''), 'Bayar Bon ' || v_bon.nama_pelanggan),
    v_id_pay, FALSE
  )
  ON CONFLICT (id_mutasi) DO NOTHING;

  v_dibayar := COALESCE(v_bon.total_dibayar, 0) + v_bayar;
  v_sisa := GREATEST(0, COALESCE(v_bon.nominal_tagihan, 0) - v_dibayar);

  UPDATE public.bon SET
    total_dibayar = v_dibayar,
    sisa_tagihan  = v_sisa,
    status_bon    = CASE WHEN v_sisa = 0 THEN 'LUNAS' WHEN v_dibayar > 0 THEN 'SEBAGIAN' ELSE 'BELUM_LUNAS' END
  WHERE id_bon = v_id_bon;

  RETURN jsonb_build_object(
    'ok', true,
    'id_pembayaran', v_id_pay,
    'ringkasan', public.get_ringkasan_json()
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_update_pay_bon(p_data JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_id_pay   TEXT := TRIM(COALESCE(p_data->>'id_pembayaran', ''));
  v_old_pay  public.pembayaran_bon%ROWTYPE;
  v_bon      public.bon%ROWTYPE;
  v_ts       TEXT;
  v_new_pay  NUMERIC;
  v_metode   TEXT;
  v_catatan  TEXT;
  v_dibayar  NUMERIC;
  v_sisa     NUMERIC;
BEGIN
  IF v_id_pay = '' THEN
    RAISE EXCEPTION 'id_pembayaran wajib diisi.';
  END IF;

  SELECT * INTO v_old_pay FROM public.pembayaran_bon WHERE id_pembayaran = v_id_pay AND NOT dihapus;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pembayaran bon % tidak ditemukan.', v_id_pay;
  END IF;

  v_ts      := COALESCE(NULLIF(TRIM(p_data->>'timestamp'), ''), v_old_pay."timestamp");
  v_new_pay := GREATEST(0, COALESCE((p_data->>'nominal_bayar')::NUMERIC, v_old_pay.nominal_bayar));
  v_metode  := CASE WHEN UPPER(COALESCE(p_data->>'metode_bayar', v_old_pay.metode_bayar)) = 'SALDO' THEN 'SALDO' ELSE 'CASH' END;
  v_catatan := COALESCE(p_data->>'catatan', v_old_pay.catatan);

  UPDATE public.pembayaran_bon SET
    "timestamp"   = v_ts,
    nominal_bayar = v_new_pay,
    metode_bayar  = v_metode,
    catatan       = v_catatan
  WHERE id_pembayaran = v_id_pay;

  UPDATE public.mutasi_kas SET
    "timestamp"    = v_ts,
    jenis_aset     = v_metode,
    nominal_mutasi = v_new_pay,
    keterangan     = COALESCE(NULLIF(TRIM(v_catatan), ''), keterangan)
  WHERE NOT dihapus
    AND (referensi_id = v_id_pay OR id_mutasi = 'MTS-' || v_id_pay);

  SELECT * INTO v_bon FROM public.bon WHERE id_bon = v_old_pay.id_bon AND NOT dihapus;
  IF FOUND THEN
    IF v_new_pay > (COALESCE(v_bon.sisa_tagihan, 0) + COALESCE(v_old_pay.nominal_bayar, 0)) THEN
      RAISE EXCEPTION 'Nominal bayar baru (%) melebihi sisa tagihan (%).', v_new_pay, (COALESCE(v_bon.sisa_tagihan, 0) + COALESCE(v_old_pay.nominal_bayar, 0))
        USING ERRCODE = '23514';
    END IF;
    v_dibayar := GREATEST(0, COALESCE(v_bon.total_dibayar, 0) + (v_new_pay - COALESCE(v_old_pay.nominal_bayar, 0)));
    v_sisa := GREATEST(0, COALESCE(v_bon.nominal_tagihan, 0) - v_dibayar);
    UPDATE public.bon SET
      total_dibayar = v_dibayar,
      sisa_tagihan  = v_sisa,
      status_bon    = CASE WHEN v_sisa = 0 THEN 'LUNAS' WHEN v_dibayar > 0 THEN 'SEBAGIAN' ELSE 'BELUM_LUNAS' END
    WHERE id_bon = v_bon.id_bon;
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'id_pembayaran', v_id_pay,
    'ringkasan', public.get_ringkasan_json()
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_soft_delete(p_sheet TEXT, p_id TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_sheet     TEXT := UPPER(TRIM(COALESCE(p_sheet, '')));
  v_id        TEXT := TRIM(COALESCE(p_id, ''));
  v_trx       public.transaksi%ROWTYPE;
  v_mut       public.mutasi_kas%ROWTYPE;
  v_pay       public.pembayaran_bon%ROWTYPE;
  v_bon       public.bon%ROWTYPE;
  v_bon_ids   TEXT[];
  v_pay_ids   TEXT[];
  v_dibayar   NUMERIC;
  v_sisa      NUMERIC;
BEGIN
  IF v_sheet = 'TRANSAKSI' THEN
    SELECT * INTO v_trx FROM public.transaksi WHERE id_transaksi = v_id AND NOT dihapus;
    UPDATE public.transaksi SET dihapus = TRUE WHERE id_transaksi = v_id;

    SELECT COALESCE(array_agg(id_bon), ARRAY[]::TEXT[])
    INTO v_bon_ids
    FROM public.bon
    WHERE NOT dihapus AND (id_transaksi = v_id OR (v_trx.id_bon <> '' AND id_bon = v_trx.id_bon));

    IF cardinality(v_bon_ids) > 0 THEN
      PERFORM public.rpc_bulk_soft_delete_bon(v_bon_ids);
    END IF;

  ELSIF v_sheet = 'MUTASI_KAS' THEN
    SELECT * INTO v_mut FROM public.mutasi_kas WHERE id_mutasi = v_id AND NOT dihapus;
    UPDATE public.mutasi_kas SET dihapus = TRUE WHERE id_mutasi = v_id;

    IF FOUND AND UPPER(v_mut.kategori_mutasi) = 'PEMBAYARAN_BON' THEN
      SELECT * INTO v_pay
      FROM public.pembayaran_bon
      WHERE NOT dihapus
        AND (id_pembayaran = v_mut.referensi_id OR 'MTS-' || id_pembayaran = v_mut.id_mutasi)
      LIMIT 1;
      IF FOUND THEN
        UPDATE public.pembayaran_bon SET dihapus = TRUE WHERE id_pembayaran = v_pay.id_pembayaran;
        SELECT * INTO v_bon FROM public.bon WHERE id_bon = v_pay.id_bon AND NOT dihapus;
        IF FOUND THEN
          v_dibayar := GREATEST(0, COALESCE(v_bon.total_dibayar, 0) - COALESCE(v_pay.nominal_bayar, 0));
          v_sisa := GREATEST(0, COALESCE(v_bon.nominal_tagihan, 0) - v_dibayar);
          UPDATE public.bon SET
            total_dibayar = v_dibayar,
            sisa_tagihan  = v_sisa,
            status_bon    = CASE WHEN v_sisa = 0 THEN 'LUNAS' WHEN v_dibayar > 0 THEN 'SEBAGIAN' ELSE 'BELUM_LUNAS' END
          WHERE id_bon = v_bon.id_bon;
        END IF;
      END IF;
    END IF;

  ELSIF v_sheet = 'PEMBAYARAN_BON' THEN
    SELECT * INTO v_pay FROM public.pembayaran_bon WHERE id_pembayaran = v_id AND NOT dihapus;
    UPDATE public.pembayaran_bon SET dihapus = TRUE WHERE id_pembayaran = v_id;
    UPDATE public.mutasi_kas SET dihapus = TRUE WHERE NOT dihapus AND (referensi_id = v_id OR id_mutasi = 'MTS-' || v_id);
    IF FOUND AND v_pay.id_bon IS NOT NULL THEN
      SELECT * INTO v_bon FROM public.bon WHERE id_bon = v_pay.id_bon AND NOT dihapus;
      IF FOUND THEN
        v_dibayar := GREATEST(0, COALESCE(v_bon.total_dibayar, 0) - COALESCE(v_pay.nominal_bayar, 0));
        v_sisa := GREATEST(0, COALESCE(v_bon.nominal_tagihan, 0) - v_dibayar);
        UPDATE public.bon SET
          total_dibayar = v_dibayar,
          sisa_tagihan  = v_sisa,
          status_bon    = CASE WHEN v_sisa = 0 THEN 'LUNAS' WHEN v_dibayar > 0 THEN 'SEBAGIAN' ELSE 'BELUM_LUNAS' END
        WHERE id_bon = v_bon.id_bon;
      END IF;
    END IF;

  ELSIF v_sheet = 'BON' THEN
    SELECT COALESCE(array_agg(id_pembayaran), ARRAY[]::TEXT[])
    INTO v_pay_ids
    FROM public.pembayaran_bon
    WHERE id_bon = v_id AND NOT dihapus;

    UPDATE public.pembayaran_bon SET dihapus = TRUE WHERE id_bon = v_id AND NOT dihapus;
    IF cardinality(v_pay_ids) > 0 THEN
      UPDATE public.mutasi_kas
      SET dihapus = TRUE
      WHERE NOT dihapus
        AND (
          referensi_id = ANY(v_pay_ids)
          OR id_mutasi = ANY(SELECT 'MTS-' || pid FROM unnest(v_pay_ids) AS pid)
        );
    END IF;
    UPDATE public.bon SET dihapus = TRUE WHERE id_bon = v_id;

  ELSIF v_sheet = 'DATA_NOMOR' THEN
    UPDATE public.data_nomor SET dihapus = TRUE WHERE id_nomor = v_id;
  ELSE
    RAISE EXCEPTION 'Sheet % tidak dikenali untuk soft_delete.', v_sheet;
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'sheet', v_sheet,
    'id', v_id,
    'ringkasan', public.get_ringkasan_json()
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_bulk_soft_delete_bon(p_ids TEXT[] DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_target_bon_ids TEXT[];
  v_pay_ids        TEXT[];
  v_deleted_count  INTEGER := 0;
BEGIN
  IF p_ids IS NULL THEN
    SELECT COALESCE(array_agg(id_bon), ARRAY[]::TEXT[]) INTO v_target_bon_ids FROM public.bon WHERE NOT dihapus;
  ELSE
    SELECT COALESCE(array_agg(id_bon), ARRAY[]::TEXT[]) INTO v_target_bon_ids FROM public.bon WHERE id_bon = ANY(p_ids) AND NOT dihapus;
  END IF;

  IF cardinality(v_target_bon_ids) > 0 THEN
    SELECT COALESCE(array_agg(id_pembayaran), ARRAY[]::TEXT[])
    INTO v_pay_ids
    FROM public.pembayaran_bon
    WHERE id_bon = ANY(v_target_bon_ids) AND NOT dihapus;

    UPDATE public.pembayaran_bon SET dihapus = TRUE WHERE id_bon = ANY(v_target_bon_ids) AND NOT dihapus;
    IF cardinality(v_pay_ids) > 0 THEN
      UPDATE public.mutasi_kas
      SET dihapus = TRUE
      WHERE NOT dihapus
        AND (
          referensi_id = ANY(v_pay_ids)
          OR id_mutasi = ANY(SELECT 'MTS-' || pid FROM unnest(v_pay_ids) AS pid)
        );
    END IF;

    UPDATE public.bon SET dihapus = TRUE WHERE id_bon = ANY(v_target_bon_ids) AND NOT dihapus;
    GET DIAGNOSTICS v_deleted_count = ROW_COUNT;
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'deleted_count', v_deleted_count,
    'ringkasan', public.get_ringkasan_json()
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_purge_all_bon()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  UPDATE public.pembayaran_bon SET dihapus = TRUE WHERE NOT dihapus;
  UPDATE public.bon SET dihapus = TRUE WHERE NOT dihapus;
  UPDATE public.mutasi_kas
  SET dihapus = TRUE
  WHERE NOT dihapus
    AND (
      UPPER(TRIM(kategori_mutasi)) = 'PEMBAYARAN_BON'
      OR UPPER(TRIM(referensi_id)) LIKE 'PAY-%'
    );
  UPDATE public.transaksi
  SET dihapus = TRUE
  WHERE NOT dihapus
    AND (
      UPPER(TRIM(status_bayar)) = 'BON'
      OR TRIM(id_bon) <> ''
    );

  RETURN jsonb_build_object(
    'ok', true,
    'ringkasan', public.get_ringkasan_json()
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_reset_all_data(
  p_include_nomor BOOLEAN DEFAULT FALSE,
  p_keep_pengeluaran_kas BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  UPDATE public.transaksi SET dihapus = TRUE WHERE NOT dihapus;
  UPDATE public.bon SET dihapus = TRUE WHERE NOT dihapus;
  UPDATE public.pembayaran_bon SET dihapus = TRUE WHERE NOT dihapus;

  IF p_keep_pengeluaran_kas THEN
    UPDATE public.mutasi_kas
    SET dihapus = TRUE
    WHERE NOT dihapus
      AND NOT (nominal_mutasi < 0 OR UPPER(TRIM(kategori_mutasi)) = 'PENGELUARAN_STARTUP');
  ELSE
    UPDATE public.mutasi_kas SET dihapus = TRUE WHERE NOT dihapus;
  END IF;

  IF p_include_nomor THEN
    UPDATE public.data_nomor SET dihapus = TRUE WHERE NOT dihapus;
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'ringkasan', public.get_ringkasan_json()
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_create_monthly_backup(p_tipe TEXT DEFAULT 'AUTO_MONTHLY')
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_now_wib  TIMESTAMP := now() AT TIME ZONE 'Asia/Jakarta';
  v_periode  TEXT := to_char(v_now_wib, 'YYYY-MM');
  v_tipe     TEXT := CASE WHEN UPPER(COALESCE(p_tipe, '')) = 'MANUAL' THEN 'MANUAL' ELSE 'AUTO_MONTHLY' END;
  v_id       TEXT := 'BKP-' || to_char(v_now_wib, 'YYYYMMDDHH24MISSMS');
  v_snap     JSONB;
  v_ringk    JSONB;
  v_cnt_trx  INTEGER;
  v_cnt_mut  INTEGER;
  v_cnt_bon  INTEGER;
  v_created  TIMESTAMPTZ;
BEGIN
  IF current_setting('role', true) = 'anon' THEN
    RAISE EXCEPTION 'Akses ditolak.' USING ERRCODE = '42501';
  END IF;

  v_snap    := public.rpc_bootstrap(0);
  v_ringk   := v_snap->'ringkasan';
  v_cnt_trx := jsonb_array_length(COALESCE(v_snap->'transaksi', '[]'::jsonb));
  v_cnt_mut := jsonb_array_length(COALESCE(v_snap->'mutasi_kas', '[]'::jsonb));
  v_cnt_bon := jsonb_array_length(COALESCE(v_snap->'bon', '[]'::jsonb));
  INSERT INTO public.backup_logs (
    id_backup, periode, tipe_backup, jumlah_transaksi, jumlah_mutasi,
    jumlah_bon, ringkasan, snapshot_data
  ) VALUES (
    v_id, v_periode, v_tipe, v_cnt_trx, v_cnt_mut, v_cnt_bon, v_ringk, v_snap
  )
  RETURNING created_at INTO v_created;

  -- Enforce 24-month snapshot retention
  DELETE FROM public.backup_logs
  WHERE id_backup NOT IN (
    SELECT id_backup FROM public.backup_logs ORDER BY created_at DESC LIMIT 24
  );

  RETURN jsonb_build_object(
    'ok', true,
    'backup', jsonb_build_object(
      'id_backup',        v_id,
      'periode',          v_periode,
      'tipe_backup',      v_tipe,
      'jumlah_transaksi', v_cnt_trx,
      'jumlah_mutasi',    v_cnt_mut,
      'jumlah_bon',       v_cnt_bon,
      'ringkasan',        v_ringk,
      'created_at',       v_created
    )
  );
END;
$$;

-- 5. RLS & PERMISSIONS -------------------------------------------------------
-- Single-owner POS model: signup must be disabled in Supabase Auth settings,
-- and any authenticated owner session has full operational access.

ALTER TABLE public.master         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transaksi      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mutasi_kas     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bon            ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pembayaran_bon ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.data_nomor     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.backup_logs    ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'master', 'transaksi', 'mutasi_kas', 'bon',
    'pembayaran_bon', 'data_nomor', 'backup_logs'
  ] LOOP
    EXECUTE format('DROP POLICY IF EXISTS "owner_select_%I" ON public.%I', tbl, tbl);
    EXECUTE format('DROP POLICY IF EXISTS "owner_insert_%I" ON public.%I', tbl, tbl);
    EXECUTE format('DROP POLICY IF EXISTS "owner_update_%I" ON public.%I', tbl, tbl);
    EXECUTE format('DROP POLICY IF EXISTS "owner_delete_%I" ON public.%I', tbl, tbl);

    EXECUTE format(
      'CREATE POLICY "owner_select_%I" ON public.%I FOR SELECT TO authenticated USING (true)',
      tbl, tbl
    );
    EXECUTE format(
      'CREATE POLICY "owner_insert_%I" ON public.%I FOR INSERT TO authenticated WITH CHECK (true)',
      tbl, tbl
    );
    EXECUTE format(
      'CREATE POLICY "owner_update_%I" ON public.%I FOR UPDATE TO authenticated USING (true) WITH CHECK (true)',
      tbl, tbl
    );
    EXECUTE format(
      'CREATE POLICY "owner_delete_%I" ON public.%I FOR DELETE TO authenticated USING (true)',
      tbl, tbl
    );
  END LOOP;
END $$;

REVOKE ALL ON TABLE
  public.master, public.transaksi, public.mutasi_kas, public.bon,
  public.pembayaran_bon, public.data_nomor, public.backup_logs, public.v_ringkasan
FROM PUBLIC, anon;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.master, public.transaksi, public.mutasi_kas, public.bon,
  public.pembayaran_bon, public.data_nomor, public.backup_logs
TO authenticated;

GRANT SELECT ON public.v_ringkasan TO authenticated;

REVOKE ALL ON FUNCTION
  public.get_ringkasan_json(),
  public.rpc_bootstrap(INTEGER),
  public.rpc_add_transaksi(JSONB),
  public.rpc_update_transaksi(JSONB),
  public.rpc_pay_bon(JSONB),
  public.rpc_update_pay_bon(JSONB),
  public.rpc_soft_delete(TEXT, TEXT),
  public.rpc_bulk_soft_delete_bon(TEXT[]),
  public.rpc_purge_all_bon(),
  public.rpc_reset_all_data(BOOLEAN, BOOLEAN),
  public.rpc_create_monthly_backup(TEXT)
FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION
  public.get_ringkasan_json(),
  public.rpc_bootstrap(INTEGER),
  public.rpc_add_transaksi(JSONB),
  public.rpc_update_transaksi(JSONB),
  public.rpc_pay_bon(JSONB),
  public.rpc_update_pay_bon(JSONB),
  public.rpc_soft_delete(TEXT, TEXT),
  public.rpc_bulk_soft_delete_bon(TEXT[]),
  public.rpc_purge_all_bon(),
  public.rpc_reset_all_data(BOOLEAN, BOOLEAN),
  public.rpc_create_monthly_backup(TEXT)
TO authenticated;

-- 6. DEFAULT MASTER SEED -----------------------------------------------------

INSERT INTO public.master (tipe, kode, nama_nilai, kategori, aktif, catatan) VALUES
  ('SETTING', 'NAMA_USAHA', 'TATA CELL', 'SETTING', 'YA', ''),
  ('SETTING', 'MATA_UANG', 'IDR', 'SETTING', 'YA', ''),
  ('SETTING', 'ZONA_WAKTU', 'Asia/Jakarta', 'SETTING', 'YA', ''),
  ('LAYANAN', 'LYN-001', 'Pulsa', 'PRABAYAR', 'YA', ''),
  ('LAYANAN', 'LYN-002', 'Paket Data', 'PRABAYAR', 'YA', ''),
  ('LAYANAN', 'LYN-003', 'PLN Token', 'LISTRIK', 'YA', ''),
  ('LAYANAN', 'LYN-004', 'Listrik Pascabayar', 'TAGIHAN', 'YA', ''),
  ('LAYANAN', 'LYN-005', 'Topup E-Wallet', 'EWALLET', 'YA', ''),
  ('LAYANAN', 'LYN-006', 'Transfer Bank (TF)', 'TRANSFER', 'YA', ''),
  ('LAYANAN', 'LYN-007', 'Tarik Tunai (Tartun)', 'TUNAI', 'YA', ''),
  ('LAYANAN', 'LYN-008', 'Setor Tunai', 'TUNAI', 'YA', ''),
  ('LAYANAN', 'LYN-009', 'Tarik PKH', 'TUNAI', 'YA', ''),
  ('LAYANAN', 'LYN-010', 'PBB', 'TAGIHAN', 'YA', ''),
  ('LAYANAN', 'LYN-011', 'BPJS', 'TAGIHAN', 'YA', ''),
  ('LAYANAN', 'LYN-012', 'Topup Games', 'HIBURAN', 'YA', ''),
  ('LAYANAN', 'LYN-013', 'Paket Tlp', 'PRABAYAR', 'YA', ''),
  ('LAYANAN', 'LYN-014', 'Cek Saldo / Admin / Parkir / Ganti', 'LAINNYA', 'YA', ''),
  ('SUMBER',  'SUM-001', 'Orderkuota', 'APLIKASI', 'YA', ''),
  ('SUMBER',  'SUM-002', 'MyIM3', 'APLIKASI', 'YA', ''),
  ('SUMBER',  'SUM-003', 'GoPay', 'EWALLET', 'YA', ''),
  ('SUMBER',  'SUM-004', 'DANA', 'EWALLET', 'YA', ''),
  ('SUMBER',  'SUM-005', 'SeaBank', 'BANK', 'YA', ''),
  ('SUMBER',  'SUM-006', 'Krom Bank', 'BANK', 'YA', ''),
  ('SUMBER',  'SUM-007', 'BRImo', 'BANK', 'YA', ''),
  ('SUMBER',  'SUM-008', 'Buku Agen', 'AGEN', 'YA', '')
ON CONFLICT (tipe, kode) DO NOTHING;

-- 7. OPTIONAL PG_CRON MONTHLY AUTO-BACKUP (1st of month 07:05 WIB = 00:05 UTC)
DO $$
DECLARE
  v_jobid BIGINT;
BEGIN
  IF to_regclass('cron.job') IS NOT NULL THEN
    SELECT jobid INTO v_jobid FROM cron.job WHERE jobname = 'tatacell-monthly-backup' LIMIT 1;
    IF v_jobid IS NOT NULL THEN
      PERFORM cron.unschedule(v_jobid);
    END IF;
    PERFORM cron.schedule(
      'tatacell-monthly-backup',
      '5 0 1 * *',
      $cron$SELECT public.rpc_create_monthly_backup('AUTO_MONTHLY');$cron$
    );
  END IF;
END $$;
