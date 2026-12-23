-- Saved results and live-check history. Only the site's own server may touch these.
create table public.receipts (
  id text primary key check (id ~ '^[A-Za-z0-9_-]{12}$'),
  payload jsonb not null check (pg_column_size(payload) < 300000),
  created_at timestamptz not null default now()
);
create index receipts_created_idx on public.receipts (created_at);

create table public.probe_runs (
  id bigint generated always as identity primary key,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  result jsonb
);
create index probe_runs_started_idx on public.probe_runs (started_at);

-- Row-level security with no policies: visitors and signed-in users get nothing.
alter table public.receipts enable row level security;
alter table public.probe_runs enable row level security;
grant select, insert on public.receipts to service_role;
grant select, insert, update on public.probe_runs to service_role;

-- False once today's limit is reached, so nobody can fill the database.
create function public.save_receipt(_id text, _payload jsonb) returns boolean
language plpgsql set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(7101);
  if (select count(*) from public.receipts where created_at > now() - interval '1 day') >= 500 then return false; end if;
  insert into public.receipts (id, payload) values (_id, _payload);
  return true;
end $$;

create function public.read_receipt(_id text) returns jsonb
language sql stable set search_path = '' as $$
  select payload || jsonb_build_object('created_at', created_at) from public.receipts where id = _id
$$;

-- Hands out one live check every ten minutes. Everyone else gets null.
create function public.claim_probe() returns bigint
language plpgsql set search_path = '' as $$
declare claimed bigint;
begin
  perform pg_advisory_xact_lock(7102);
  if exists (select 1 from public.probe_runs where started_at > now() - interval '10 minutes') then return null; end if;
  insert into public.probe_runs default values returning id into claimed;
  return claimed;
end $$;

create function public.finish_probe(_id bigint, _result jsonb) returns void
language sql set search_path = '' as $$
  update public.probe_runs set finished_at = now(), result = _result where id = _id and finished_at is null
$$;

create function public.last_probe() returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('finished_at', finished_at, 'result', result) from public.probe_runs
  where finished_at is not null order by finished_at desc limit 1
$$;

revoke execute on function public.save_receipt(text, jsonb), public.read_receipt(text), public.claim_probe(), public.finish_probe(bigint, jsonb), public.last_probe() from public, anon, authenticated;
grant execute on function public.save_receipt(text, jsonb), public.read_receipt(text), public.claim_probe(), public.finish_probe(bigint, jsonb), public.last_probe() to service_role;
