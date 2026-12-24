/** Everything that can go wrong, in words a person can use, with a drawing that shows it. */
export type Drawing = 'address' | 'missing' | 'private' | 'torn' | 'broken' | 'waiting' | 'offline' | 'large' | 'other-lock' | 'no-lock' | 'jammed' | 'stopped' | 'moved'
export interface Trouble {
  code: string
  what: string
  /** How to put it right. Text between backticks is shown as code. */
  fix: string
  drawing: Drawing
  /** Trying again could help. */
  again: boolean
  /** A command to run in the project. */
  command?: string
}
const t = (code: string, drawing: Drawing, again: boolean, what: string, fix: string, command?: string): Trouble => ({ code, drawing, again, what, fix, ...(command && { command }) })
const EXAMPLE = 'It should look like `github.com/someone/their-app`.'

export const TROUBLE = {
  empty: t('empty', 'address', false, 'Paste the address of a public GitHub repo.', EXAMPLE),
  'not-an-address': t('not-an-address', 'address', false, 'That is not a web address.', EXAMPLE),
  'not-a-repo': t('not-a-repo', 'address', false, 'That is not the address of a GitHub repo.', EXAMPLE),
  'bad-branch': t('bad-branch', 'address', false, 'That branch name is not supported.', 'Leave the branch out to check the main one, or paste the address again from GitHub.'),
  not_found: t('not_found', 'private', false, 'That repo is private or does not exist. Only public repos work here.', 'Check the spelling, or make the repo public while you check it.'),
  too_large: t('too_large', 'large', false, 'This repo is too large to read here.', 'Put the database files in a smaller public repo, and check that one.'),
  too_slow: t('too_slow', 'waiting', true, 'This repo took too long to download.', 'It may be too large for the 20 seconds we allow. Try again, or put the database files in a smaller public repo and check that one.'),
  github_down: t('github_down', 'broken', true, 'GitHub did not answer.', 'Try again in a few minutes, or use a sample.'),
  unreadable: t('unreadable', 'torn', true, 'GitHub sent something we could not read.', 'Try again in a few minutes, or use a sample.'),
  no_database: t('no_database', 'no-lock', false, 'This Amplify project has no migrations, so it has no database rules to check.', 'If the rules live somewhere else, commit them to the `migrations` folder and try again.'),
  not_postgres: t('not_postgres', 'other-lock', false, 'This app uses a database such as MySQL, which has no row rules. Its own code decides who gets in, and we cannot check that.', 'Only Postgres databases can be checked here.'),
  no_rules: t('no_rules', 'no-lock', false, 'This database has no row rules, so the app’s own code decides who gets in.', 'We test rules inside the database and cannot check that code. Add row level security to your tables, then try again.'),
  no_migrations: t('no_migrations', 'missing', false, 'This app’s database rules are not in the repo.', 'Run this in the project, commit the `supabase/migrations` folder, and try again.', 'supabase db pull'),
  slow_down: t('slow_down', 'waiting', true, 'Too many requests. Try again in a minute.', 'The samples need no download, so they still run.'),
  daily_limit: t('daily_limit', 'waiting', false, 'Today’s share of reading repos is used up, for everyone together.', 'The site runs on a free plan, so there is a limit for each day. Try again tomorrow. The samples need no download, so they still run.'),
  failed: t('failed', 'broken', true, 'Something went wrong on our side. The samples still work.', 'Try again in a minute.'),
  offline: t('offline', 'offline', true, 'You are offline, so we cannot read the repo.', 'Reconnect and we carry on by ourselves. A check that has already started will finish in this tab.'),
} satisfies Record<string, Trouble>
export type RepoTrouble = keyof typeof TROUBLE

/** A message from the server is shown as it came. The page adds the drawing and the next step. */
export function fromServer(code: unknown, message: unknown): Trouble {
  const known = typeof code === 'string' && Object.hasOwn(TROUBLE, code) ? TROUBLE[code as RepoTrouble] : undefined
  const said = typeof message === 'string' && message.length < 400 ? message : ''
  if (!known) return code === 'bad_url' ? { ...TROUBLE['not-a-repo'], what: said || TROUBLE['not-a-repo'].what } : TROUBLE.failed
  // These hold the next step inside the message, which the page shows on its own line.
  return known.code === 'no_migrations' || known.code === 'no_rules' || known.code === 'github_down' || known.code === 'daily_limit' || !said ? known : { ...known, what: said }
}
export class Failed extends Error {
  readonly trouble: Trouble
  constructor(trouble: Trouble) { super(trouble.what); this.trouble = trouble }
}

export const RUN_TROUBLE = {
  'no-start': t('no-start', 'jammed', true, 'The check could not start in this browser.', 'Your own app needs a current desktop browser. Reload the page, or open it in another one.'),
  timeout: t('timeout', 'waiting', true, 'This took too long, so it was stopped.', 'Nothing was proved either way. Some SQL can loop forever, so we stop after 90 seconds.'),
  stopped: t('stopped', 'stopped', true, 'Stopped.', 'Nothing was proved either way.'),
  crashed: t('crashed', 'jammed', true, 'The check broke off part way.', 'Nothing was proved either way. We started it again once by ourselves, and it broke off again. Closing other tabs can free the memory it needs.'),
} satisfies Record<string, Trouble>
