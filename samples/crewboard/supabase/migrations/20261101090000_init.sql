-- Crewboard: job tracking for small contractors
create extension if not exists "uuid-ossp";

create type public.job_status as enum ('quoted', 'scheduled', 'done');

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  business_name text,
  created_at timestamptz not null default now()
);

create table public.clients (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  phone text,
  address text
);

create table public.jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade, -- the contractor
  client_id uuid not null references public.clients(id) on delete cascade,
  title text not null,
  status public.job_status not null default 'quoted',
  price_cents integer not null default 0 check (price_cents >= 0),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;
alter table public.clients enable row level security;
alter table public.jobs enable row level security;

create policy "Users read own profile" on public.profiles for select using (auth.uid() = id);
create policy "Users update own profile" on public.profiles for update using (auth.uid() = id);

create policy "Users manage own clients" on public.clients for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "Users read own jobs" on public.jobs for select using (auth.uid() = user_id);
create policy "Users add own jobs" on public.jobs for insert with check (auth.uid() = user_id);
create policy "Users change own jobs" on public.jobs for update using (auth.uid() = user_id);
create policy "Users delete own jobs" on public.jobs for delete using (auth.uid() = user_id);

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, coalesce(new.raw_user_meta_data->>'full_name', new.email));
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
