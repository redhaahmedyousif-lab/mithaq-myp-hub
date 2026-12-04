-- ============================================================================
-- ميثاق MYP — إعداد Supabase (قاعدة البيانات + التخزين + الصلاحيات)
-- شغّل هذا الملف مرة واحدة: Supabase ← SQL Editor ← New query ← الصق ← Run
-- قبل التشغيل: غيّر البريد في السطر المعلَّم ↓ إلى بريد حساب الأدمن.
-- ============================================================================

-- 1) جدول المحتوى: صف واحد يحمل كل بيانات المنصة بصيغة JSON
create table if not exists public.site_content (
  id         text primary key,
  data       jsonb not null,
  updated_at timestamptz not null default now()
);

-- 2) قائمة حسابات الأدمن المسموح لها بالكتابة (لا يقرؤها أي زائر)
create table if not exists public.admins (
  email text primary key
);
insert into public.admins (email) values ('admin@school.bh')   -- ↓ غيّر هذا البريد
on conflict do nothing;

-- 3) دالة تتحقق أن المستخدم الحالي أدمن (security definer لتتمكن من قراءة جدول admins)
create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins where lower(email) = lower(auth.jwt() ->> 'email'));
$$;

-- 4) سياسات الأمان (RLS): القراءة للجميع، الكتابة للأدمن فقط
alter table public.site_content enable row level security;
alter table public.admins       enable row level security;   -- بلا سياسات = مغلق تماماً أمام المتصفح

drop policy if exists "public read content" on public.site_content;
create policy "public read content" on public.site_content
  for select using (true);

drop policy if exists "admins insert content" on public.site_content;
create policy "admins insert content" on public.site_content
  for insert to authenticated with check (public.is_admin());

drop policy if exists "admins update content" on public.site_content;
create policy "admins update content" on public.site_content
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

-- 5) حاوية الملفات العامة: أي طالب يفتح/يحمّل الملف برابطه، والرفع للأدمن فقط
insert into storage.buckets (id, name, public)
values ('myp-files', 'myp-files', true)
on conflict (id) do update set public = true;

drop policy if exists "admins upload files" on storage.objects;
create policy "admins upload files" on storage.objects
  for insert to authenticated with check (bucket_id = 'myp-files' and public.is_admin());

drop policy if exists "admins update files" on storage.objects;
create policy "admins update files" on storage.objects
  for update to authenticated using (bucket_id = 'myp-files' and public.is_admin());

drop policy if exists "admins delete files" on storage.objects;
create policy "admins delete files" on storage.objects
  for delete to authenticated using (bucket_id = 'myp-files' and public.is_admin());
