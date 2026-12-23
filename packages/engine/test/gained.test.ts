import { describe, expect, it } from 'vitest'
import { check, loadSource, loadTarget, translate } from '../src/index.ts'
import { gained, rulesInForce } from '../src/gained.ts'
import { sample } from './helpers.ts'

describe('the rules behind a looser result', () => {
  const NOTES = [{ path: '1.sql', sql: `create table public.notes (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id), body text);
alter table public.notes enable row level security;
create policy "old" on public.notes for select using (true);
drop policy "old" on public.notes;
create policy "own" on public.notes for all to authenticated using (auth.uid() = user_id);
create policy "add" on public.notes for insert to authenticated with check (auth.uid() = user_id);
create view public.titles as select body from public.notes;
create function public.count_notes() returns bigint language sql stable as $$ select count(*) from public.notes $$;` }]
  const compareWith = async (keys: string[], extra: string) => {
    const t = await translate(NOTES), files = [...t.files, { path: 'migrations/9.sql', sql: extra }], src = await loadSource(NOTES), dst = await loadTarget(files)
    try { expect(dst.errors).toEqual([]); return await gained(Object.fromEntries([...keys.map((k) => [k, 'looser']), ['notes.delete.owner', 'same']]), { files: NOTES, rules: await rulesInForce(src) }, { files, rules: await rulesInForce(dst) }) } finally { await Promise.all([src.db.close(), dst.db.close()]) }
  }
  it('lists what is in force for that action and person, with file and line', async () => {
    const r = await compareWith(['notes.select.other', 'notes.select.stranger'], `create policy "everyone" on public.notes for select using (true);`)
    expect(r.map((x) => [x.key, x.before.map((b) => b.name), x.after.map((b) => b.name)])).toEqual([['notes.select.other', ['own'], ['everyone', 'own']], ['notes.select.stranger', [], ['everyone']]])
    expect(r[0]!.before[0]).toEqual({ name: 'own', sql: 'create policy "own" on public.notes for all to authenticated using (auth.uid() = user_id)', file: '1.sql', line: 5 })
    expect(r[0]!.after[0]).toMatchObject({ file: 'migrations/9.sql', line: 1 })
  }, 40_000)
  it('shows a rule as it is now when it was altered, or made by code', async () => {
    const [r] = await compareWith(['notes.select.other'], `alter policy "own" on public.notes using (body is null);\ndo $$ begin execute 'create policy hidden on public.notes for select using (true)'; end $$;`)
    expect(r!.after.map((x) => [x.name, x.file, x.line])).toEqual([['hidden', '', 0], ['own', 'migrations/9.sql', 1]]); expect(r!.after[1]!.sql).toContain('body IS NULL')
  }, 40_000)
  it('gives the definition of a view or function, and an empty list when rules are off', async () => {
    const r = await compareWith(['titles.view.other', 'count_notes.call.stranger', 'notes.select.other', 'gone.view.other'], `alter table public.notes disable row level security;`)
    expect(r.map((x) => [x.before.map((b) => b.name), x.after.map((b) => b.name)])).toEqual([[['titles'], ['titles']], [['count_notes'], ['count_notes']], [['own'], []], [[], []]])
    expect(r[0]!.before[0]!.sql).toMatch(/^create view/); expect(r[1]!.after[0]!.line).toBeGreaterThan(0)
  }, 40_000)
  it('is filled by a real check, one entry per looser permission, and empty on a pass', async () => {
    // This sign-up trigger is too unusual to convert, so nothing keeps people from adding their own row first.
    const r = await check([{ path: '1.sql', sql: `create table public.profiles (id uuid primary key references auth.users(id), role text not null default 'user');
alter table public.profiles enable row level security;
create policy "add own" on public.profiles for insert to authenticated with check (auth.uid() = id);
create policy "read own" on public.profiles for select to authenticated using (auth.uid() = id);
create function public.new_user() returns trigger language plpgsql security definer set search_path = public as $$ begin if tg_op = 'INSERT' then insert into public.profiles (id) values (new.id); end if; return new; end $$;
create trigger t after insert on auth.users for each row execute function public.new_user();` }])
    const looser = Object.keys(r.verdicts).filter((k) => r.verdicts[k] === 'looser')
    expect(looser).toEqual(['profiles.self-insert.other']); expect(r.gained.map((g) => g.key)).toEqual(looser)
    expect(r.gained[0]!.before.map((x) => x.name)).toEqual(['add own']); expect(r.gained[0]!.after.map((x) => x.name)).toEqual(['add own'])
    expect((await check(sample('crewboard').sql)).gained).toEqual([])
  }, 40_000)
})
