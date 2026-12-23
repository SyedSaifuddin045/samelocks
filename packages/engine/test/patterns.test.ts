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
})
