import { describe, expect, it } from 'vitest'
import { attack, check, compare, loadSource, loadTarget, translate } from '../src/index.ts'

const one = (sql: string) => [{ path: '20260101000000_a.sql', sql }]
const looser = (v: Record<string, string>) => Object.keys(v).filter((k) => v[k] === 'looser')
const NOTES = `create table public.notes (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id), body text);
alter table public.notes enable row level security;
create policy "own" on public.notes for all using (auth.uid() = user_id) with check (auth.uid() = user_id);`

/** The checker is only worth something if it fails when the translation is wrong. */
describe.concurrent('catches a bad translation', () => {
  const sabotage = async (change: (sql: string) => string) => {
    const t = await translate(one(NOTES)), ids = new Set(Object.keys(t.userIds))
    const [a, b] = await Promise.all([loadSource(one(NOTES)), loadTarget(t.files.map((f) => ({ ...f, sql: change(f.sql) })))])
    expect(b.errors).toEqual([])
    const v = compare(await attack(a, ids), await attack(b, ids))
    await Promise.all([a.db.close(), b.db.close()])
    return looser(v)
  }
  it('row-level security switched off', async () => { expect(await sabotage((s) => s.replaceAll('enable row level', 'disable row level'))).toContain('notes.select.stranger') }, 30_000)
  it('a policy that lets everyone in', async () => { expect(await sabotage((s) => s.replace('using ((select auth.uid()) = user_id)', 'using (true)'))).toContain('notes.delete.other') }, 30_000)
  it('does not call a database that failed to load a pass', async () => {
    const [a, b] = await Promise.all([loadSource(one(NOTES)), loadTarget(one(NOTES))])
    const ids = new Set(['notes.user_id'])
    expect(b.errors).toHaveLength(1)
    expect(new Set(Object.values(compare(await attack(a, ids), await attack(b, ids))))).toEqual(new Set(['untested']))
  }, 30_000)
})

describe.concurrent('common patterns', () => {
  it('role helper: has_role(auth.uid(), ...)', async () => {
    const r = await check(one(`create type public.app_role as enum ('admin', 'user');
create table public.user_roles (id uuid primary key default gen_random_uuid(), user_id uuid references auth.users(id) on delete cascade not null, role app_role not null, unique (user_id, role));
alter table public.user_roles enable row level security;
create or replace function public.has_role(_user_id uuid, _role app_role) returns boolean language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.user_roles where user_id = _user_id and role = _role) $$;
create policy "Admins read roles" on public.user_roles for select to authenticated using (public.has_role(auth.uid(), 'admin'));
create policy "Users read own" on public.user_roles for select to authenticated using (user_id = auth.uid());`))
    expect(r.errors).toEqual({ source: [], target: [] }); expect(r.passed).toBe(true)
  }, 30_000)

  it('shared rows through a membership table', async () => {
    const r = await check(one(`create table public.teams (id uuid primary key default gen_random_uuid(), name text not null, owner_id uuid not null references auth.users);
create table public.members (team_id uuid references public.teams(id), user_id uuid references auth.users(id), primary key (team_id, user_id));
alter table teams enable row level security; alter table members enable row level security;
create policy m on members for select using (user_id = auth.uid());
create policy t on teams for select using (id in (select team_id from members where user_id = auth.uid()) or owner_id = auth.uid());
create policy i on teams for insert with check (auth.uid() is not null and owner_id = auth.uid()::uuid);`))
    expect(r.errors).toEqual({ source: [], target: [] }); expect(r.passed).toBe(true)
    expect(r.translation.userIds).toEqual({ 'teams.owner_id': 'traced', 'members.user_id': 'traced' })
  }, 30_000)

  it('storage, realtime and pg_cron are reported, not dropped silently', async () => {
    const r = await check(one(`${NOTES}
insert into storage.buckets (id, name, public) values ('photos', 'photos', true);
create policy "photo read" on storage.objects for select using (bucket_id = 'photos');
alter publication supabase_realtime add table public.notes;
create extension if not exists pg_cron;`))
    expect(r.errors).toEqual({ source: [], target: [] }); expect(r.passed).toBe(true)
    const lost = r.translation.findings.filter((f) => f.status === 'needs-you')
    expect(lost).toHaveLength(4); expect(lost.map((f) => f.line)).toEqual([4, 5, 6, 7])
  }, 30_000)

  it('keeps non-English text and comments in place', async () => {
    const r = await check(one(`-- café ☕ 笔记 🔒\ncreate table public.notes (id serial primary key, título text default 'olá 👋', user_id uuid /* 所有者 */ references auth.users(id));
alter table public.notes enable row level security; create policy "só o dono 🔒" on public.notes for select using (auth.uid() = user_id);`))
    expect(r.errors).toEqual({ source: [], target: [] }); expect(r.passed).toBe(true)
    expect(r.translation.files[0]!.sql).toContain(`título text default 'olá 👋', user_id text /* 所有者 */ references auth."user"(id)`)
  }, 30_000)

  it('Supabase dashboard style: quoted names and dropped policies', async () => {
    const r = await check(one(`create table "public"."Orders" ("id" uuid not null default gen_random_uuid(), "customer" uuid not null default auth.uid(), "total" numeric);
alter table "public"."Orders" enable row level security;
alter table "public"."Orders" add constraint "Orders_pkey" primary key ("id");
alter table "public"."Orders" add constraint "Orders_customer_fkey" foreign key ("customer") references "auth"."users"("id") on delete cascade;
create policy "open" on "public"."Orders" as permissive for select to public using (true);
drop policy "open" on "public"."Orders";
create policy "own" on "public"."Orders" as permissive for select to authenticated using (("auth"."uid"() = "customer"));`))
    expect(r.errors).toEqual({ source: [], target: [] }); expect(r.passed).toBe(true)
    expect(r.target['Orders.select.owner']!.result).toBe('allow')
  }, 30_000)

  it('a column added later, and an update rule with a literal cast', async () => {
    const r = await check(one(`create table public.posts (id bigserial primary key, title text not null); alter table public.posts enable row level security;
alter table public.posts add column author uuid references auth.users(id) default auth.uid();
create policy r on public.posts for select using (true);
create policy w on public.posts for update to authenticated using (author = auth.uid() and author <> '00000000-0000-0000-0000-000000000000'::uuid);`))
    expect(r.errors).toEqual({ source: [], target: [] }); expect(r.passed).toBe(true)
  }, 30_000)

  it('PL/pgSQL: variables, loops, returned tables, overloads and helper schemas', async () => {
    const r = await check(one(`create schema private; grant usage on schema private to authenticated;
create table public.runners (id uuid primary key references auth.users(id), visible boolean default true);
create table public.orders (id uuid primary key default gen_random_uuid(), runner_id uuid references public.runners(id), state text);
alter table runners enable row level security; alter table orders enable row level security;
create function private.me() returns uuid language sql stable as $$ select auth.uid() $$;
create policy r on runners for select using (id = private.me()); create policy o on orders for select using (runner_id = private.me());
create function public.workloads() returns table(runner_id uuid,workload bigint) language sql stable security definer set search_path='' as $$ select r.id,count(o.id) from public.runners r left join public.orders o on o.runner_id=r.id and o.state in ('A') where r.visible group by r.id; $$;
insert into public.runners (id) select u from unnest(array['00000000-0000-4000-8000-0000000000f2']::uuid[]) as u where false and not exists (select 1 from public.runners x where x.id = u);
create view public.latest with (security_invoker = true) as with me as (select auth.uid() as who) select o.id from orders o join me on o.runner_id = me.who join (select id as rid from runners) x on x.rid = o.runner_id;
create function public.old(_x int) returns table(runner_id uuid) language sql as $$ select id from public.runners $$; drop function public.old(int);
create function public.mine(_state text) returns setof orders language plpgsql stable security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_owner uuid; -- who is asking
begin
  if v_uid is null then raise exception 'Sign in; please'; end if;
  select runner_id into v_owner from orders where runner_id = v_uid limit 1;
  return query select * from orders where runner_id = v_owner and v_owner = auth.uid();
end $$;
create function public.mine(_state text, _max int) returns bigint language sql stable security definer set search_path = public as $$ select count(*) from orders where runner_id = auth.uid() $$;
do $$ declare uid uuid; begin
  foreach uid in array array['00000000-0000-4000-8000-0000000000f1'::uuid] loop delete from public.runners where id = uid; end loop;
end $$;
revoke execute on all functions in schema public from public, anon; grant execute on function public.workloads() to authenticated;`))
    expect(r.errors).toEqual({ source: [], target: [] })
    expect(Object.values(r.verdicts)).not.toContain('looser'); expect(Object.values(r.verdicts)).not.toContain('stricter')
    expect(r.target['workloads.call.stranger']!.result).toBe('deny'); expect(r.target['orders.select.owner']!.result).toBe('allow')
  }, 30_000)

  it('grants what the original granted, however it was written', async () => {
    const r = await check(one(`alter default privileges in schema public revoke all on functions from anon;
create table public.notes (id uuid primary key default gen_random_uuid(), user_id uuid references auth.users(id), title text, secret text);
do $$ begin execute 'alter table public.notes enable row level security'; execute 'create policy p on public.notes for all to authenticated using (user_id = auth.uid())'; end $$;
revoke all on public.notes from anon, authenticated; grant select on public.notes to authenticated; grant update (title) on public.notes to authenticated;
create function public.peek() returns bigint language sql security definer as $$ select count(*) from public.notes $$; revoke execute on function public.peek() from public;`))
    expect(r.errors).toEqual({ source: [], target: [] }); expect(new Set(Object.values(r.verdicts))).toEqual(new Set(['same']))
    expect(r.translation.files.at(-1)!.sql).toContain('grant select, update (title) on public.notes to authenticated;'); expect(r.target['peek.call.stranger']!.result).toBe('deny')
  }, 30_000)

  it('a file Postgres cannot read is reported, not fatal', async () => {
    const r = await check([...one(NOTES), { path: '20260102000000_b.sql', sql: 'create tabel oops (' }])
    expect(r.passed).toBe(false); expect(r.translation.findings.some((f) => f.status === 'could-not-read')).toBe(true); expect(r.verdicts['notes.select.owner']).toBe('same')
  }, 30_000)

  it('a trigger that imitates a key error does not count as permission', async () => {
    const r = await check(one(`${NOTES} create function public.stop() returns trigger language plpgsql as $$ begin raise exception 'no' using errcode = '23505'; end $$; create trigger s before insert on notes for each row execute function public.stop();`))
    expect(r.verdicts['notes.insert.other']).toBe('untested'); expect(r.passed).toBe(false)
  }, 30_000)
})
