# Access checks: before and after the move

SameLocks compares an app before and after its move. These two checks use the same engine to answer the same question at other times.

| Check | Question | Where |
|---|---|---|
| **Who can get in today** | Who can already reach this app's data? | `report.today`, from `run()` |
| **Test a change** | Does this new migration let anyone new in? | `testChange()` |

Neither has a page yet.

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
- It works on apps SameLocks has translated, not on any Amplify project.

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

## Why it also reads the rules

The attack uses fixed rows, so on its own it misses rules such as *anyone can read finished jobs*: our test job is not finished. We confirmed that miss before building this. So the engine also reads the rules in force, and reports any that are not tied to a person named on the row.

## What it does not catch

- **Power under other names.** We look for columns such as `role`, `user_role`, `is_admin`, `is_staff` and `user_type`. A `plan` or `credits` column is not checked.
- **What a function returns for other inputs.** Each one is tried with one set of values.
- **Whether open access is a mistake.** A public blog should be public. The person decides.
- **Files, live updates and Edge Functions.** Only the database is checked.
