-- 명지의 공부방: 로그인한 사람마다 자기 계획·기록을 저장하는 표
-- Supabase → SQL Editor → New query 에 전부 붙여넣고 Run 을 누르세요. 한 번만 하면 돼요.

create table if not exists public.user_data (
  user_id uuid primary key references auth.users (id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- 내 데이터는 나만 보고 고칠 수 있게 (다른 사람 것은 절대 못 봄)
alter table public.user_data enable row level security;

drop policy if exists "read own data" on public.user_data;
drop policy if exists "insert own data" on public.user_data;
drop policy if exists "update own data" on public.user_data;
drop policy if exists "delete own data" on public.user_data;

create policy "read own data" on public.user_data
  for select to authenticated using (auth.uid() = user_id);
create policy "insert own data" on public.user_data
  for insert to authenticated with check (auth.uid() = user_id);
create policy "update own data" on public.user_data
  for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "delete own data" on public.user_data
  for delete to authenticated using (auth.uid() = user_id);

grant select, insert, update, delete on public.user_data to authenticated;
