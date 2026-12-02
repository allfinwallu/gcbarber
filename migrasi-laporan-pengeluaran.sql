-- =====================================================================
-- GC BARBER — LAPORAN PENGELUARAN (OWNER / KAPSTER / UMUM)
-- Harian, mingguan, bulanan dengan aturan periode yang SAMA seperti aplikasi.
--
-- AMAN dijalankan di database yang sedang dipakai:
--   * Hanya MENAMBAH view dan fungsi baru (nama baru, tidak bentrok).
--   * TIDAK mengubah / menghapus tabel, data, policy, atau fungsi PIN yang ada.
--   * Boleh dijalankan berulang kali (create or replace).
--
-- Cara pakai: Supabase > SQL Editor > New query > tempel semua > Run.
--
-- Kenapa view, bukan tabel baru?
--   Pengeluaran sudah tersimpan di tabel `expenses`. Siapa yang mengeluarkan
--   dibaca dari awalan keterangan: "[ALLFIN] ...", "[OWNER] ...", "[UMUM] ...",
--   dan "[NAMA|QRIS] ..." berarti dibayar QRIS. Keterangan tanpa awalan
--   (data lama) dianggap OWNER dan Tunai. Tabel baru hanya akan menggandakan
--   data dan bisa tidak sinkron. View selalu membaca data terbaru.
--
-- ATURAN PERIODE (sama dengan aplikasi):
--   harian   = tanggal acuan saja
--   mingguan = 7 hari terakhir: tanggal acuan dikurangi 6 hari s/d tanggal acuan
--   bulanan  = tanggal 1 s/d akhir bulan dari tanggal acuan
--   tanggal acuan bawaan = hari ini (WIB)
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. DETAIL PENGELUARAN (1 baris = 1 pengeluaran, sudah diurai)
-- ---------------------------------------------------------------------
create or replace view public.v_pengeluaran
with (security_invoker = true) as
select
  e.id,
  e.date                                   as tanggal,
  e.expense_time                           as jam,
  coalesce(upper(trim((regexp_match(e.description, '^\[([^\]|]+)(\|[^\]]*)?\]'))[1])), 'OWNER') as oleh,
  case
    when coalesce(upper(trim((regexp_match(e.description, '^\[([^\]|]+)(\|[^\]]*)?\]'))[1])), 'OWNER') = 'OWNER' then 'OWNER'
    when coalesce(upper(trim((regexp_match(e.description, '^\[([^\]|]+)(\|[^\]]*)?\]'))[1])), 'OWNER') = 'UMUM'  then 'UMUM'
    else 'KAPSTER'
  end                                      as kelompok,
  case when e.description ~* '^\[[^\]]*\|QRIS\]' then 'QRIS' else 'Tunai' end as metode,
  (e.description ~* '^\[[^\]]*\]\s*VOUCHER PELANGGAN') as is_voucher,
  regexp_replace(e.description, '^\[[^\]]*\]\s*', '')   as alasan,
  e.amount                                 as nominal,
  e.created_at
from public.expenses e;

-- ---------------------------------------------------------------------
-- 2. LAPORAN PENGELUARAN PER PERIODE
--    Contoh:
--      select * from public.laporan_pengeluaran('mingguan');
--      select * from public.laporan_pengeluaran('bulanan', '2026-11-15');
--      select * from public.laporan_pengeluaran('harian', current_date);
--    p_periode: 'harian' | 'mingguan' | 'bulanan' | 'semua'
--    Hasil: 1 baris per kelompok + orang + metode, plus subtotal dan total.
-- ---------------------------------------------------------------------
create or replace function public.laporan_pengeluaran(
  p_periode text,
  p_acuan   date default ((now() at time zone 'Asia/Jakarta')::date)
)
returns table (
  kelompok     text,
  oleh         text,
  metode       text,
  jumlah_item  bigint,
  total        numeric
)
language sql
stable
security invoker
set search_path = public
as $$
  with rentang as (
    select
      case p_periode
        when 'harian'   then p_acuan
        when 'mingguan' then p_acuan - 6
        when 'bulanan'  then date_trunc('month', p_acuan)::date
        else date '0001-01-01' end as awal,
      case p_periode
        when 'harian'   then p_acuan
        when 'mingguan' then p_acuan
        when 'bulanan'  then (date_trunc('month', p_acuan) + interval '1 month' - interval '1 day')::date
        else date '9999-12-31' end as akhir
  ),
  d as (
    select v.* from public.v_pengeluaran v, rentang r
    where v.tanggal between r.awal and r.akhir
  )
  select
    case when t.g_kel = 1 then 'TOTAL SEMUA'
         when t.g_oleh = 1 then 'SUBTOTAL ' || t.kelompok
         else t.kelompok end                                  as kelompok,
    case when t.g_oleh = 1 then '' else t.oleh end             as oleh,
    case when t.g_metode = 1 then 'Tunai+QRIS' else t.metode end as metode,
    t.jumlah_item,
    t.total
  from (
    select
      kelompok, oleh, metode,
      grouping(kelompok) as g_kel,
      grouping(oleh)     as g_oleh,
      grouping(metode)   as g_metode,
      count(*)           as jumlah_item,
      sum(nominal)       as total
    from d
    group by rollup (kelompok, oleh, metode)
  ) t
  order by
    t.g_kel,
    case t.kelompok when 'OWNER' then 1 when 'KAPSTER' then 2 else 3 end,
    t.g_oleh, t.oleh,
    t.g_metode, t.metode;
$$;

-- ---------------------------------------------------------------------
-- 3. PERBANDINGAN HARIAN / MINGGUAN / BULANAN (acuan = hari ini WIB)
--    Contoh: select * from public.v_rekap_pengeluaran_periode;
-- ---------------------------------------------------------------------
create or replace view public.v_rekap_pengeluaran_periode
with (security_invoker = true) as
with acuan as (select ((now() at time zone 'Asia/Jakarta')::date) as hari_ini),
p as (
  select 'harian'::text as periode, hari_ini as awal, hari_ini as akhir, 1 as urut from acuan
  union all select 'mingguan', hari_ini - 6, hari_ini, 2 from acuan
  union all select 'bulanan', date_trunc('month', hari_ini)::date,
         (date_trunc('month', hari_ini) + interval '1 month' - interval '1 day')::date, 3 from acuan
)
select
  p.periode,
  p.awal  as dari_tanggal,
  p.akhir as sampai_tanggal,
  coalesce(sum(v.nominal) filter (where v.kelompok = 'OWNER'),   0) as owner,
  coalesce(sum(v.nominal) filter (where v.kelompok = 'KAPSTER'), 0) as kapster,
  coalesce(sum(v.nominal) filter (where v.kelompok = 'UMUM'),    0) as umum,
  coalesce(sum(v.nominal), 0)                                       as total,
  coalesce(sum(v.nominal) filter (where v.metode = 'Tunai'), 0)     as total_tunai,
  coalesce(sum(v.nominal) filter (where v.metode = 'QRIS'),  0)     as total_qris
from p
left join public.v_pengeluaran v on v.tanggal between p.awal and p.akhir
group by p.periode, p.awal, p.akhir, p.urut
order by p.urut;

-- ---------------------------------------------------------------------
-- 4. HAK AKSES (hanya baca, sama seperti data kerja lain)
-- ---------------------------------------------------------------------
revoke all on public.v_pengeluaran, public.v_rekap_pengeluaran_periode from public;
grant select on public.v_pengeluaran, public.v_rekap_pengeluaran_periode to anon, authenticated;

revoke all on function public.laporan_pengeluaran(text, date) from public;
grant execute on function public.laporan_pengeluaran(text, date) to anon, authenticated;
