-- =====================================================================
-- GC BARBER — CADANGAN STRUKTUR DATABASE SUPABASE
-- Isi: tabel, fungsi PIN, dan aturan keamanan (RLS).
--
-- KAPAN DIPAKAI
--   Hanya kalau database dibuat ulang / proyek Supabase dipindah.
--   Jalankan di Supabase > SQL Editor > New query > tempel semua > Run.
--
-- JANGAN dijalankan di database yang sedang dipakai sekarang.
--   Fungsi di sini bisa bentrok dengan fungsi lama (nama sama, tipe beda)
--   dan membuat aplikasi error. Untuk memeriksa database yang sekarang,
--   pakai file cek-rls.sql (hanya membaca, tidak mengubah apa pun).
--
-- Aman dijalankan ulang di database KOSONG/BARU (memakai "if not exists").
-- Data lama (transaksi, dll.) tidak ikut: ini hanya struktur.
-- =====================================================================

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------
-- 1. TABEL
-- ---------------------------------------------------------------------

-- Daftar layanan (potong rambut, dll.)
create table if not exists public.services (
  id          bigint generated always as identity primary key,
  name        text    not null,
  price       numeric not null check (price > 0),
  created_at  timestamptz not null default now()
);

-- Transaksi: 1 baris = 1 kepala
create table if not exists public.transactions (
  id               bigint generated always as identity primary key,
  date             date    not null,
  employee         text    not null,
  customer         text,
  service          text    not null,
  amount           numeric not null check (amount > 0),
  payment_method   text    not null default 'Tunai' check (payment_method in ('Tunai','QRIS')),
  transaction_time text,
  client_id        text unique,          -- mencegah data ganda saat antrean offline dikirim ulang
  created_at       timestamptz not null default now()
);

-- Pengeluaran (voucher juga disimpan di sini, awalan "[NAMA] VOUCHER PELANGGAN 2x")
create table if not exists public.expenses (
  id           bigint generated always as identity primary key,
  date         date    not null,
  description  text    not null,
  amount       numeric not null check (amount > 0),
  expense_time text,
  client_id    text unique,
  created_at   timestamptz not null default now()
);

-- Tabungan ruko. Setoran = nominal plus, pengambilan owner = nominal minus.
create table if not exists public.savings (
  id          bigint generated always as identity primary key,
  date        date    not null,
  amount      numeric not null check (amount <> 0),
  saver_name  text,
  client_id   text unique,
  created_at  timestamptz not null default now()
);

-- Log transaksi yang dihapus (siapa, kapan, alasan)
create table if not exists public.deleted_transactions (
  id               bigint generated always as identity primary key,
  date             date,
  employee         text,
  customer         text,
  service          text,
  amount           numeric,
  payment_method   text,
  transaction_time text,
  reason           text,
  deleted_by       text,
  deleted_on       date,
  created_at       timestamptz not null default now()
);

-- Kapster dan skema bagi hasil
create table if not exists public.employees (
  id          bigint generated always as identity primary key,
  name        text    not null unique,
  ratio       text    not null default '60/40',
  base_salary numeric not null default 0,
  active      boolean not null default true
);

-- Pengaturan umum (hanya 2 kunci yang diizinkan, lihat fungsi save_setting)
create table if not exists public.settings (
  key   text primary key,
  value jsonb
);

-- PIN owner: hanya 1 baris. Disimpan sebagai hash, tidak bisa dibaca dari aplikasi.
create table if not exists public.owner_pin (
  id           int primary key check (id = 1),
  pin_hash     text not null,
  failed       int  not null default 0,
  locked_until timestamptz
);

create index if not exists transactions_date_idx on public.transactions (date);
create index if not exists expenses_date_idx     on public.expenses (date);
create index if not exists savings_date_idx      on public.savings (date);

-- ---------------------------------------------------------------------
-- 2. FUNGSI PIN & PENGATURAN
--    Semua perubahan pengaturan wajib lewat fungsi ini dan memeriksa PIN
--    di server. 5x PIN salah = terkunci 2 menit.
-- ---------------------------------------------------------------------

-- Pemeriksa PIN internal (tidak bisa dipanggil dari aplikasi)
create or replace function public._check_owner_pin(p_pin text)
returns boolean
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  r public.owner_pin%rowtype;
begin
  select * into r from public.owner_pin where id = 1 for update;
  if not found then return false; end if;

  if r.locked_until is not null and r.locked_until > now() then
    return false;
  end if;

  if p_pin is not null and r.pin_hash = extensions.crypt(p_pin, r.pin_hash) then
    update public.owner_pin set failed = 0, locked_until = null where id = 1;
    return true;
  end if;

  if r.failed + 1 >= 5 then
    update public.owner_pin set failed = 0, locked_until = now() + interval '2 minutes' where id = 1;
  else
    update public.owner_pin set failed = r.failed + 1 where id = 1;
  end if;
  return false;
end;
$$;

-- Login owner
create or replace function public.verify_owner_pin(p_pin text)
returns boolean
language sql
security definer
set search_path = public, extensions
as $$
  select public._check_owner_pin(p_pin);
$$;

-- Ganti PIN (4-6 angka)
create or replace function public.change_owner_pin(p_old text, p_new text)
returns boolean
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  if p_new is null or p_new !~ '^[0-9]{4,6}$' then
    return false;
  end if;
  if not public._check_owner_pin(p_old) then
    return false;
  end if;
  update public.owner_pin
     set pin_hash = extensions.crypt(p_new, extensions.gen_salt('bf')), failed = 0, locked_until = null
   where id = 1;
  return true;
end;
$$;

-- Simpan daftar kapster. Format p_list: [{"name":"allfin","ratio":"100/0","baseSalary":0,"active":true}, ...]
create or replace function public.save_employees(p_pin text, p_list jsonb)
returns boolean
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  if not public._check_owner_pin(p_pin) then
    return false;
  end if;
  if p_list is null or jsonb_typeof(p_list) <> 'array' or jsonb_array_length(p_list) = 0 then
    return false;
  end if;

  delete from public.employees
   where lower(name) not in (select lower(trim(x->>'name')) from jsonb_array_elements(p_list) x);

  insert into public.employees (name, ratio, base_salary, active)
  select lower(trim(x->>'name')),
         coalesce(nullif(trim(x->>'ratio'), ''), '60/40'),
         coalesce((x->>'baseSalary')::numeric, 0),
         coalesce((x->>'active')::boolean, true)
    from jsonb_array_elements(p_list) x
   where coalesce(trim(x->>'name'), '') <> ''
  on conflict (name) do update
     set ratio = excluded.ratio, base_salary = excluded.base_salary, active = excluded.active;
  return true;
end;
$$;

-- Simpan 1 pengaturan. Hanya kunci yang dikenal yang diterima.
create or replace function public.save_setting(p_pin text, p_key text, p_value jsonb)
returns boolean
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  if p_key not in ('can_view_other_earnings', 'wa_number') then
    return false;
  end if;
  if not public._check_owner_pin(p_pin) then
    return false;
  end if;
  insert into public.settings (key, value) values (p_key, p_value)
  on conflict (key) do update set value = excluded.value;
  return true;
end;
$$;

-- Fungsi dipanggil aplikasi lewat anon key. Fungsi internal ditutup.
revoke all on function public._check_owner_pin(text)                 from public, anon, authenticated;
revoke all on function public.verify_owner_pin(text)                 from public;
revoke all on function public.change_owner_pin(text, text)           from public;
revoke all on function public.save_employees(text, jsonb)            from public;
revoke all on function public.save_setting(text, text, jsonb)        from public;
grant execute on function public.verify_owner_pin(text)              to anon, authenticated;
grant execute on function public.change_owner_pin(text, text)        to anon, authenticated;
grant execute on function public.save_employees(text, jsonb)         to anon, authenticated;
grant execute on function public.save_setting(text, text, jsonb)     to anon, authenticated;

-- ---------------------------------------------------------------------
-- 3. RLS (ATURAN KEAMANAN BARIS)
--    Aplikasi tidak memakai login akun, jadi kapster dan owner sama-sama
--    "anon". Karena itu:
--    - Data kerja (transaksi, pengeluaran, tabungan, layanan, log):
--      boleh dibaca, ditambah, dihapus. TIDAK boleh diubah (UPDATE).
--    - Kapster, pengaturan, PIN: hanya boleh dibaca (kapster, pengaturan)
--      atau tidak boleh disentuh sama sekali (PIN). Perubahan hanya lewat
--      fungsi di atas yang memeriksa PIN.
-- ---------------------------------------------------------------------

alter table public.services             enable row level security;
alter table public.transactions         enable row level security;
alter table public.expenses             enable row level security;
alter table public.savings              enable row level security;
alter table public.deleted_transactions enable row level security;
alter table public.employees            enable row level security;
alter table public.settings             enable row level security;
alter table public.owner_pin            enable row level security;

-- Cabut semua hak bawaan, lalu beri hanya yang perlu
revoke all on public.services, public.transactions, public.expenses, public.savings,
              public.deleted_transactions, public.employees, public.settings, public.owner_pin
  from anon, authenticated;

grant select, insert, delete on public.services, public.transactions, public.expenses,
                                public.savings, public.deleted_transactions to anon, authenticated;
grant select on public.employees, public.settings to anon, authenticated;
-- owner_pin: tanpa hak sama sekali untuk anon / authenticated

do $$
declare t text;
begin
  foreach t in array array['services','transactions','expenses','savings','deleted_transactions'] loop
    execute format('drop policy if exists "app_select" on public.%I', t);
    execute format('drop policy if exists "app_insert" on public.%I', t);
    execute format('drop policy if exists "app_delete" on public.%I', t);
    execute format('create policy "app_select" on public.%I for select to anon, authenticated using (true)', t);
    execute format('create policy "app_insert" on public.%I for insert to anon, authenticated with check (true)', t);
    execute format('create policy "app_delete" on public.%I for delete to anon, authenticated using (true)', t);
  end loop;
end $$;

drop policy if exists "app_select" on public.employees;
drop policy if exists "app_select" on public.settings;
create policy "app_select" on public.employees for select to anon, authenticated using (true);
create policy "app_select" on public.settings  for select to anon, authenticated using (true);
-- owner_pin: RLS aktif tanpa policy = tertutup total

-- ---------------------------------------------------------------------
-- 4. REALTIME (supaya perubahan langsung muncul di HP lain)
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['services','transactions','expenses','savings'] loop
      if not exists (select 1 from pg_publication_tables
                      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
        execute format('alter publication supabase_realtime add table public.%I', t);
      end if;
    end loop;
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 5. DATA AWAL
-- ---------------------------------------------------------------------
insert into public.employees (name, ratio, base_salary, active) values
  ('allfin', '100/0', 0, true),
  ('molan',  '60/40', 0, true)
on conflict (name) do nothing;

insert into public.settings (key, value) values
  ('can_view_other_earnings', 'false'::jsonb),
  ('wa_number', '"089604194991"'::jsonb)
on conflict (key) do nothing;

-- PIN owner awal = 1234. WAJIB diganti segera setelah login pertama:
-- Setting > Keamanan > ubah PIN. (Atau ganti angka 1234 di bawah sebelum Run.)
insert into public.owner_pin (id, pin_hash)
values (1, extensions.crypt('1234', extensions.gen_salt('bf')))
on conflict (id) do nothing;

-- ---------------------------------------------------------------------
-- 6. LAPORAN PENGELUARAN OWNER / KAPSTER / UMUM (view + fungsi, hanya baca)
--    Salinan dari migrasi-laporan-pengeluaran.sql supaya cadangan struktur lengkap.
--    Di database yang SUDAH berjalan, cukup jalankan migrasi-laporan-pengeluaran.sql.
-- ---------------------------------------------------------------------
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
