-- =====================================================================
-- GC BARBER — PEMERIKSA KEAMANAN DATABASE (HANYA MEMBACA, TIDAK MENGUBAH)
-- Aman dijalankan di database yang sedang dipakai.
-- Supabase > SQL Editor > New query > tempel > Run.
-- Hasilnya ada 3 tabel (geser ke bawah / pilih tab hasil). Salin ketiganya
-- ke Claude untuk diperiksa.
-- =====================================================================

-- HASIL 1: apakah RLS aktif di tiap tabel?  (rls_aktif harus true semua)
select c.relname as tabel, c.relrowsecurity as rls_aktif
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r'
order by 1;

-- HASIL 2: aturan (policy) yang ada. Perhatikan baris dengan cmd = UPDATE / ALL
-- dan tabel owner_pin / employees / settings.
select tablename as tabel, policyname as nama_aturan, cmd, roles, qual as syarat_baca, with_check as syarat_tulis
from pg_policies
where schemaname = 'public'
order by 1, 2;

-- HASIL 3: fungsi PIN & pengaturan. Pastikan security_definer = true
-- dan ada fungsi: verify_owner_pin, change_owner_pin, save_employees, save_setting.
select p.proname as fungsi, pg_get_function_identity_arguments(p.oid) as argumen,
       p.prosecdef as security_definer
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
order by 1;
