-- =====================================================================
-- GC BARBER — LOG QRIS MASUK (dari notifikasi GoPay Merchant)
--
-- AMAN dijalankan di database yang sedang dipakai:
--   * Hanya MENAMBAH satu tabel baru: qris_masuk.
--   * TIDAK mengubah tabel, data, atau policy yang sudah ada.
--   * Boleh dijalankan berulang kali.
--
-- Aturan akses sama seperti tabel kerja lain: baca, tambah, hapus. TIDAK ada UPDATE.
-- Cara pakai: Supabase > SQL Editor > New query > tempel semua > Run.
-- =====================================================================

create table if not exists public.qris_masuk (
  id            bigint generated always as identity primary key,
  date          date    not null,
  amount        numeric not null check (amount > 0),
  source        text    not null default 'GoPay Merchant',
  raw_text      text,                 -- teks notifikasi asli (untuk dicek kalau nominal salah)
  received_time text,                 -- jam diterima, mis. "14.05"
  client_id     text unique,          -- mencegah ganda: 1 notifikasi = 1 baris
  created_at    timestamptz not null default now()
);

alter table public.qris_masuk enable row level security;
revoke all on public.qris_masuk from anon, authenticated;
grant select, insert, delete on public.qris_masuk to anon, authenticated;

drop policy if exists "app_select" on public.qris_masuk;
drop policy if exists "app_insert" on public.qris_masuk;
drop policy if exists "app_delete" on public.qris_masuk;
create policy "app_select" on public.qris_masuk for select to anon, authenticated using (true);
create policy "app_insert" on public.qris_masuk for insert to anon, authenticated with check (true);
create policy "app_delete" on public.qris_masuk for delete to anon, authenticated using (true);

-- Realtime (supaya HP lain ikut melihat daftar QRIS masuk)
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables
                      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'qris_masuk') then
    alter publication supabase_realtime add table public.qris_masuk;
  end if;
end $$;
