import { bundleFiles } from '@samelocks/engine/bundle'
import type { Page } from '@playwright/test'
import crewboard from '../data/samples/crewboard.json' with { type: 'json' }
import recorded from '../data/recorded.json' with { type: 'json' }

const repo = (r = {}) => ({ repo: 'someone/their-app', commit: 'a'.repeat(40), root: '', sql: [], code: [], skipped: 0, moved: null, amplify: null, postgres: null, ...r })
const sql = (text: string, path = 'supabase/migrations/20260101000000_init.sql') => [{ path, sql: text }]
export const ADDRESS = 'github.com/someone/their-app'

/** What `bundleFiles()` puts in the zip, as it comes back from a moved repo. */
export async function moved(...added: [name: string, text: string][]) {
  const files = (await bundleFiles('Crewboard', recorded.report as never)).filter((f) => f.path === 'samelocks.json' || /^migrations\//.test(f.path)).map((f) => ({ path: f.path, text: typeof f.text === 'string' ? f.text : new TextDecoder().decode(f.text as never) }))
  return [...files, ...added.map(([name, text]) => ({ path: `migrations/${name}`, text }))]
}
export const NEW = {
  index: ['20270108160000_job_index.sql', 'create index on public.jobs (title);'] as [string, string],
  shared: ['20270111090000_shared_jobs.sql', `create policy "Shared jobs" on public.jobs\n  for select to authenticated\n  using (status = 'done');`] as [string, string],
  open: ['20270115100000_public_invoices.sql', 'create policy "Anyone can read invoices"\n  on public.invoices for select to anon\n  using (true);\ngrant select on public.invoices to anon;'] as [string, string],
  broken: ['20270108160000_job_index.sql', 'begin;\ncreate index on public.jobs (title);\ncommit;'] as [string, string],
}
export const REPOS = {
  supabase: repo({ ...crewboard, skipped: 2 }),
  /** The engine reports this one as Looser: its sign-up trigger is too unusual to convert. */
  looser: repo({ sql: sql(`create table public.profiles (id uuid primary key references auth.users(id), role text not null default 'user');
alter table public.profiles enable row level security;
create policy "add own" on public.profiles for insert to authenticated with check (auth.uid() = id);
create policy "read own" on public.profiles for select to authenticated using (auth.uid() = id);
create function public.new_user() returns trigger language plpgsql security definer set search_path = public as $$ begin if tg_op = 'INSERT' then insert into public.profiles (id) values (new.id); end if; return new; end $$;
create trigger t after insert on auth.users for each row execute function public.new_user();`) }),
  partly: repo({ sql: sql(`create table public.notes (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id), body text);
alter table public.notes enable row level security;
create policy own on public.notes for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
create table public.places (id uuid primary key, at public.no_such_type);`) }),
  loops: repo({ sql: sql(`create table public.notes (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id));
do $$ begin loop perform 1; end loop; end $$;`) }),
  nothing: repo({ amplify: sql('create schema private;', 'migrations/20270101000000_x.sql') }),
  amplify: repo({ amplify: sql(`create table public.notes (id uuid primary key default gen_random_uuid(), author_id text not null, body text);
alter table public.notes disable row level security; grant select, insert, update, delete on public.notes to anon, authenticated;`, 'migrations/20270101000000_notes.sql') }),
  refused: repo({ amplify: [{ path: 'migrations/1_notes.sql', sql: 'create table public.notes (id uuid primary key default gen_random_uuid(), author_id text not null);' }] }),
  postgres: repo({ postgres: sql(`create table users (id uuid primary key, email text); create table notes (id serial primary key, user_id uuid not null references users(id), body text);
alter table notes enable row level security;
create policy mine on notes using (user_id = current_setting('app.user_id')::uuid);`, 'schema.sql') }),
}
export const serve = (page: Page, body: unknown, status = 200) => page.route('**/api/repo?**', (r) => r.fulfill({ status, json: body }))
export const refuse = (page: Page, code: string, message = '', status = 422) => serve(page, { code, message }, status)
