create table public.job_notes (
  id bigint generated always as identity primary key,
  job_id uuid not null references public.jobs(id) on delete cascade,
  body text not null,
  created_at timestamptz not null default now()
);
alter table public.job_notes enable row level security;

create or replace function public.owns_job(_user_id uuid, _job_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.jobs where id = _job_id and user_id = _user_id)
$$;

create policy "Notes follow the job" on public.job_notes for all to authenticated
  using (public.owns_job(auth.uid(), job_id)) with check (public.owns_job(auth.uid(), job_id));

create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$ begin new.updated_at = now(); return new; end; $$;
create trigger jobs_touch before update on public.jobs for each row execute function public.touch_updated_at();
