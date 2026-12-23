-- added invoices
create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  job_id uuid not null references public.jobs(id) on delete cascade,
  amount_cents integer not null,
  paid boolean not null default false
);
create index invoices_job_idx on public.invoices (job_id);
