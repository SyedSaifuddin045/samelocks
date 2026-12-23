# Access checks: before and after the move

SameLocks compares an app before and after its move. These checks use the same engine to answer the same question at other times.

| Check | Question | Where |
|---|---|---|
| **Who can get in today** | Who can already reach this app's data? | `report.today`, from `run()` |
| **Test a change** | Does this new migration let anyone new in? | `testChange()` |
| **Come back later** | Did any migration added since the move let anyone in? | `readMove()`, then `testChanges()` |
| **Check an Amplify project** | Who can get into this Amplify app, even one we never translated? | `checkProject()` |
| **Check a Postgres app** | Who can get into this app on Neon, RDS or any Postgres server? | `checkPostgres()` |

None has a page yet.

## Who can get in today

```ts
const report = await run({ sql, code }, onProgress)
report.today   // { things, counts, complete }
```

It arrives early, as the progress message `{ stage: 'today', today }`, before the translated database is attacked. It is also in the download, in `ACCESS-CHECK.md`.

Each table, view and function gets one level and a sentence saying why:

| Level | Meaning |
|---|---|
| `unlocked` | Row rules were never turned on, and people get in |
| `promotable` | Any signed-in user can give themselves a powerful role, such as admin |
| `public` | Anyone gets in, even signed out. May be meant. |
| `shared` | Anyone who signs up reaches other people's rows. May be meant. |
| `unknown` | Not tested in full. Never show this as safe. |
| `conditional` | Our strangers were kept out, but a rule can let in people our rows do not cover |
| `private` | Only the owner got in, or nobody did |

If `complete` is false, some SQL did not load, so nothing is called `private`.

### Closing an open table today

For an open table with one owner column, `translation.proposals` holds an owner-only rule. `sql` is for Amplify. `original` is for the Supabase project as it is now, so it helps people who never move.

We run `original` on a copy of the original first. It is offered only if strangers and other users are then kept out, and the owner can still do everything they could before. Otherwise it is missing, for example when switching row rules on would wake an old rule that lets everyone read. It arrives with the `today` progress message, as `proposals`. It has not been run on a real Supabase project.

## Test a change

```ts
const result = await testChange({ translation: report.translation, change: 'create policy ...' })
```

In the browser, use `testChangeInWorker(worker, input, options)` from `@samelocks/engine/client`, with a new worker for each check.

| `outcome` | Meaning |
|---|---|
| `opens` | Someone gets in who could not before, a new table has no row rules, or people can give themselves a powerful role. Treat it as a stop. |
| `review` | Nobody new got in with our rows, but `notes` or `added` lists something to look at |
| `untested` | Part of it could not be tested, including gaps that were there before the change |
| `failed` | It did not run, so nothing was compared. See `errors`. |
| `clear` | Everything was tested and nobody new got in |

- `verdicts` holds one result per permission: the usual four, plus `new` and `removed`.
- The change must be Amplify SQL, not Supabase SQL.
- It works on any Amplify Gen 3 project. For one we did not translate, get `translation` from `understandProject()` or `checkProject()`.

## Come back later

The download includes `samelocks.json`: a fingerprint of each migration we wrote, which columns hold user IDs, and what each function's arguments mean. It holds names only, with no SQL or code. With it, a moved project can be checked again months later.

```ts
import { readMove, testChangesInWorker } from '@samelocks/engine/client'
const move = await readMove(files)   // the project's files, or its folder as the browser gives it
if (move.status === 'ready') await testChangesInWorker(worker, move, options)
```

| `status` | Meaning |
|---|---|
| `ready` | `later` lists the migrations added since. It may be empty. |
| `no-file` | There is no `samelocks.json` |
| `bad-file` | It is not one we can read |
| `edited` | `paths` lists migrations of ours that were changed or removed, and newer ones that would run before ours |

- Each migration is tested against everything before it. Testing stops at the first that fails.
- For a public repo, `/api/repo` returns the files as `moved`. Files chosen from the computer never leave the browser.
- `samelocks.json` can be edited by anyone, so every field is checked. A wrong name in it can still make a result less complete, so treat a stranger's repo with care.

## Check any Amplify project

```ts
import { checkProjectInWorker, testChangesInWorker } from '@samelocks/engine/client'
const r = await checkProjectInWorker(worker, files)   // the project's migrations/*.sql
r.today    // the same shape as report.today
r.fixes    // SQL that closes an open table, tried first on a copy
await testChangesInWorker(another, { base: r.project, later }, options)
```

- It needs nothing from SameLocks: user IDs are worked out from the project's own SQL.
- For a public repo, `/api/repo` returns the files as `amplify`, when `migrations/` sits beside `amplify.jsonc`. An Amplify project without migrations gets the error `no_database`.
- If `errors` is not empty, nothing is called `private`. That includes file names Amplify refuses.
- It reads the migrations, not the deployed database. A change made by hand on the backend does not show.

## Check any Postgres app

For apps on Neon, RDS or their own server that keep row rules in the database.

```ts
import { checkPostgresInWorker, testChangesInWorker } from '@samelocks/engine/client'
const r = await checkPostgresInWorker(worker, files, { connectsAs })   // connectsAs is optional
if (r.problem) show(r.problem.why)   // nothing was tested, which is not a pass
r.facts     // who we think is asking, and the role we used. Show it.
r.warnings  // plain sentences to show above the results
r.today, r.fixes, r.errors           // as above
await testChangesInWorker(another, { base: r.project, later }, options)
```

**Who is asking.** Every app has its own way to say it: a setting such as `app.user_id`, login claims, or a function from the host. We load the app, read its rules back from the database, and follow each setting to the columns it is compared with. Names only break ties. Each setting is then a `user`, a `group` such as a company, a `role`, or `unknown`.

**Which role the app connects as.** Postgres does not apply row rules to the role that owns a table, unless they are forced. So this matters as much as the rules do:

| `facts.roleFrom` | Meaning |
|---|---|
| `sql` | The project gives a role access, and we used it |
| `you` | It came from `connectsAs`: a role's name, or `owner` |
| `assumed` | The project does not say. We used one that does not own the tables. A table is then `conditional`, not `private`, unless its rules are forced |

Ask the person which it is, and run again with `connectsAs`.

**No user set.** Strangers are tried twice: with the settings never filled in, and with empty ones. Rules such as `app.org_id is null or ...` open up in only one of the two.

**When it cannot check.** `problem.kind` is one of:

| Kind | Meaning |
|---|---|
| `no_rules` | No table has row rules, so the app's own code decides |
| `not_loaded` | The rules are for tables that did not load, often because they are made in another file |
| `not_postgres` | MySQL or similar, which has no row rules |

Limits: only the `public` schema is attacked, and tables elsewhere are listed in `facts.elsewhere`. Apps where each person has a database login of their own (`current_user`) show as `unknown`. Rules written only in ORM code, not in SQL files, are not seen.

## When someone gains access

For each *Looser* permission, `report.gained` lists the rules in force on both sides for that action and person, or the definition of the view or function. It does not say which one caused it. A rule made by code has no line of its own, so its `file` is empty and its `line` is 0.

## Making yourself an admin

On tables with a role or admin column, an ordinary user tries three ways to gain power. Each is a permission in the grid, compared before and after like any other:

| Permission | Attempt |
|---|---|
| `profiles.self-update.other` | Change the role on their own row |
| `profiles.self-insert.other` | Sign up, then add a row for themselves with that role |
| `profiles.self-signup.other` | Ask for the role in their sign-up details |

We read the stored value afterwards, because a trigger may quietly undo the change. A role everyone starts with does not count.

### Keeping sign-up first

Supabase creates the profile row at sign-up, so a user cannot add a second one. Amplify has no such trigger. Without help, a new user could add their own row first, with any role the rules allow.

The translation prevents this. When the sign-up function fills a table that people can also add rows to, it writes one more rule, `samelocks_after_signup`: nobody gets a row there until `complete_signup()` has run for them. The replacement client runs that step before the app gets its session, so ordinary sign-ups are not affected.

If the sign-up trigger is too unusual to convert, there is no such rule. The permission then shows as *Looser* and the download is refused.

An app that already had a self-promotion hole keeps it after the move, so the verdict is *Same*. Always show `today` beside the verdicts.

### Lists of admins

Some apps keep a table such as `admins` or `staff`, where having a row at all is the power. Only our admin gets a row there. An ordinary user then tries to add themselves, as `admins.self-insert.other`.

## Why it also reads the rules

The attack uses fixed rows, so on its own it misses rules such as *anyone can read finished jobs*: our test job is not finished. We confirmed that miss before building this. So the engine also reads the rules in force, and reports any that are not tied to a person named on the row.

## What it does not catch

- **Power under other names.** We look for columns such as `role`, `user_role`, `is_admin`, `is_staff` and `user_type`. A `plan` or `credits` column is not checked.
- **What a function returns for other inputs.** Each one is tried with one set of values.
- **Whether open access is a mistake.** A public blog should be public. The person decides.
- **Files, live updates and Edge Functions.** Only the database is checked.
