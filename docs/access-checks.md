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
| `opens` | Someone gets in who could not before, or a new table has no row rules. Treat it as a stop. |
| `review` | Nobody new got in with our rows, but `notes` or `added` lists something to look at |
| `untested` | Part of it could not be tested, including gaps that were there before the change |
| `failed` | It did not run, so nothing was compared. See `errors`. |
| `clear` | Everything was tested and nobody new got in |

- `verdicts` holds one result per permission: the usual four, plus `new` and `removed`.
- The change must be Amplify SQL, not Supabase SQL.
- It works on apps SameLocks has translated, not on any Amplify project.

## Why it also reads the rules

The attack uses fixed rows, so on its own it misses rules such as *anyone can read finished jobs*: our test job is not finished. We confirmed that miss before building this. So the engine also reads the rules in force, and reports any that are not tied to a person named on the row.

## What it does not catch

- **People raising their own access**, for example by editing a `role` column on their own row.
- **What a function returns for other inputs.** Each one is tried with one set of values.
- **Whether open access is a mistake.** A public blog should be public. The person decides.
- **Files, live updates and Edge Functions.** Only the database is checked.
