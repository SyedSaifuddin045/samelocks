create type public.app_role as enum ('admin', 'member');

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text
);
create table public.user_roles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  role public.app_role not null default 'member',
  unique (user_id, role)
);
create table public.projects (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_by uuid not null default auth.uid() references auth.users(id)
);
create table public.project_members (
  project_id uuid not null references public.projects(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  primary key (project_id, user_id)
);

alter table public.profiles enable row level security;
alter table public.user_roles enable row level security;
alter table public.projects enable row level security;
alter table public.project_members enable row level security;

-- Checks a role without tripping over the table's own rules
create or replace function public.has_role(_user_id uuid, _role public.app_role)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_roles where user_id = _user_id and role = _role)
$$;
create or replace function public.is_member(_project_id uuid, _user_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.project_members where project_id = _project_id and user_id = _user_id)
$$;
create or replace function public.project_count(_user_id uuid)
returns bigint language sql stable security definer set search_path = public as $$
  select count(*) from public.projects where created_by = _user_id and _user_id = auth.uid()
$$;

create policy "Signed-in users see profiles" on public.profiles for select to authenticated using (true);
create policy "Users edit own profile" on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());
create policy "Users add own profile" on public.profiles for insert to authenticated with check (id = auth.uid());

create policy "Users see own roles" on public.user_roles for select to authenticated using (user_id = auth.uid());
create policy "Admins manage roles" on public.user_roles for all to authenticated
  using (public.has_role(auth.uid(), 'admin')) with check (public.has_role(auth.uid(), 'admin'));

create policy "Members see projects" on public.projects for select to authenticated
  using (created_by = auth.uid() or public.is_member(id, auth.uid()) or public.has_role(auth.uid(), 'admin'));
create policy "Creators add projects" on public.projects for insert to authenticated with check (created_by = auth.uid());
create policy "Creators and admins change projects" on public.projects for update to authenticated
  using (created_by = auth.uid() or public.has_role(auth.uid(), 'admin'));
create policy "Admins delete projects" on public.projects for delete to authenticated using (public.has_role(auth.uid(), 'admin'));

create policy "Members see members" on public.project_members for select to authenticated using (public.is_member(project_id, auth.uid()));
create policy "Admins manage members" on public.project_members for all to authenticated using (public.has_role(auth.uid(), 'admin'));

create view public.project_names with (security_invoker = true) as select id, name from public.projects;
