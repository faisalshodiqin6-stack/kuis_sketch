-- =========================================================
-- SKEMA SUPABASE UNTUK KUIS NOTE (Auth + Admin Panel)
-- Jalankan seluruh isi file ini di:
-- Supabase Dashboard → SQL Editor → New query → Run
-- =========================================================

-- 1. Tabel profil pengguna (terhubung ke auth.users)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  full_name text not null default '',
  avatar_url text not null default '',
  provider text not null default 'email',
  role text not null default 'user' check (role in ('user', 'admin')),
  created_at timestamptz not null default now(),
  last_sign_in_at timestamptz
);

create index if not exists profiles_email_idx on public.profiles (lower(email));
create index if not exists profiles_role_idx on public.profiles (role);

-- 2. Fungsi helper SECURITY DEFINER untuk cek admin tanpa rekursi RLS
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles
    where id = auth.uid()
      and role = 'admin'
  );
$$;

-- 3. Aktifkan Row Level Security (RLS) & berikan hak akses role Supabase
grant usage on schema public to authenticated;
grant select, update on public.profiles to authenticated;
grant execute on function public.is_admin() to authenticated;

alter table public.profiles enable row level security;

drop policy if exists "Users can view own profile" on public.profiles;
create policy "Users can view own profile"
  on public.profiles for select
  using (auth.uid() = id);

drop policy if exists "Admins can view all profiles" on public.profiles;
create policy "Admins can view all profiles"
  on public.profiles for select
  using (public.is_admin());

drop policy if exists "Users can update own profile non-role" on public.profiles;
create policy "Users can update own profile non-role"
  on public.profiles for update
  using (auth.uid() = id)
  with check (
    auth.uid() = id
    and role = (select p.role from public.profiles p where p.id = auth.uid())
  );

drop policy if exists "Admins can update any profile role" on public.profiles;
create policy "Admins can update any profile role"
  on public.profiles for update
  using (public.is_admin())
  with check (public.is_admin());

-- 4. Trigger otomatis membuat profil saat user baru mendaftar (Google / Email)
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text := coalesce(new.email, '');
  v_name text := coalesce(
    new.raw_user_meta_data->>'full_name',
    new.raw_user_meta_data->>'name',
    split_part(v_email, '@', 1)
  );
  v_avatar text := coalesce(
    new.raw_user_meta_data->>'avatar_url',
    new.raw_user_meta_data->>'picture',
    ''
  );
  v_provider text := coalesce(
    new.raw_app_meta_data->>'provider',
    'email'
  );
  v_role text := case
    when lower(v_email) = 'faisalshodiqin6@gmail.com' then 'admin'
    else 'user'
  end;
begin
  insert into public.profiles (id, email, full_name, avatar_url, provider, role, last_sign_in_at)
  values (new.id, v_email, v_name, v_avatar, v_provider, v_role, new.last_sign_in_at)
  on conflict (id) do update set
    email = excluded.email,
    full_name = case when excluded.full_name <> '' then excluded.full_name else public.profiles.full_name end,
    avatar_url = case when excluded.avatar_url <> '' then excluded.avatar_url else public.profiles.avatar_url end,
    provider = excluded.provider,
    last_sign_in_at = coalesce(excluded.last_sign_in_at, now());
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- 5. Sinkronkan user lama yang mungkin sudah ada sebelum trigger dibuat
insert into public.profiles (id, email, full_name, avatar_url, provider, role, last_sign_in_at)
select
  u.id,
  coalesce(u.email, ''),
  coalesce(u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'name', split_part(coalesce(u.email, ''), '@', 1)),
  coalesce(u.raw_user_meta_data->>'avatar_url', u.raw_user_meta_data->>'picture', ''),
  coalesce(u.raw_app_meta_data->>'provider', 'email'),
  case when lower(coalesce(u.email, '')) = 'faisalshodiqin6@gmail.com' then 'admin' else 'user' end,
  u.last_sign_in_at
from auth.users u
on conflict (id) do update set
  role = case
    when lower(public.profiles.email) = 'faisalshodiqin6@gmail.com' then 'admin'
    else public.profiles.role
  end;
