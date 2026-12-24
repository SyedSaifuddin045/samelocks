-- Checks run on our server, and what each one cost. Only the site's own server may touch these.
create table public.check_runs (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('check', 'repo')),
  started_at timestamptz not null default now(),
  finished boolean not null default false,
  -- Processor time. Until a check finishes, this is the most it may use.
  cost_ms integer not null check (cost_ms > 0)
);
create index check_runs_started_idx on public.check_runs (kind, started_at);

-- Answers for public repos, so the same version is never checked twice.
create table public.saved_checks (
  key text primary key check (key ~ '^[0-9a-f]{64}$'),
  answer jsonb not null check (pg_column_size(answer) < 500000),
  receipt text references public.receipts (id) on delete set null,
  created_at timestamptz not null default now()
);
create index saved_checks_created_idx on public.saved_checks (created_at);
create index saved_checks_receipt_idx on public.saved_checks (receipt);

-- Row-level security with no policies: visitors and signed-in users get nothing.
alter table public.check_runs enable row level security;
alter table public.saved_checks enable row level security;
grant select, insert, update, delete on public.check_runs, public.saved_checks to service_role;

-- Takes the most a check may cost out of the day's budget, before it starts. Null means the budget is spent.
create function public.claim_check(_kind text, _reserve integer, _daily integer) returns bigint
language plpgsql set search_path = '' as $$
declare claimed bigint;
begin
  perform pg_advisory_xact_lock(7103);
  delete from public.check_runs where started_at < now() - interval '2 days';
  delete from public.saved_checks where created_at < now() - interval '7 days';
  if (select coalesce(sum(cost_ms), 0) from public.check_runs where kind = _kind and started_at > now() - interval '1 day') + _reserve > _daily then return null; end if;
  insert into public.check_runs (kind, cost_ms) values (_kind, _reserve) returning id into claimed;
  return claimed;
end $$;

-- Gives back what was not used. A check that never finishes keeps its full cost.
create function public.finish_check(_id bigint, _cost integer) returns void
language sql set search_path = '' as $$
  update public.check_runs set finished = true, cost_ms = greatest(_cost, 100) where id = _id and not finished
$$;

create function public.read_check(_key text) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('answer', answer, 'receipt', receipt) from public.saved_checks where key = _key and created_at > now() - interval '7 days'
$$;

create function public.save_check(_key text, _answer jsonb, _receipt text) returns void
language sql set search_path = '' as $$
  insert into public.saved_checks (key, answer, receipt) values (_key, _answer, _receipt)
  on conflict (key) do update set answer = excluded.answer, receipt = excluded.receipt, created_at = now()
$$;

revoke execute on function public.claim_check(text, integer, integer), public.finish_check(bigint, integer), public.read_check(text), public.save_check(text, jsonb, text) from public, anon, authenticated;
grant execute on function public.claim_check(text, integer, integer), public.finish_check(bigint, integer), public.read_check(text), public.save_check(text, jsonb, text) to service_role;
