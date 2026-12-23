# 09: Any Amplify project

Run on 2026-12-23. Nothing was deployed and nothing was spent.

## Against Amplify's local backend

We wrote four migrations by hand. Three follow the patterns in Amplify's own guide: owner-only rows, an `admins` table, a shared list and public rows. The fourth plants three mistakes. SameLocks had not translated any of it.

| Check | Result |
|---|---|
| Permissions, simulation against Amplify | **114 of 114** match |
| Planted: a table with row rules off | Found, with a fix |
| Planted: a view that ignores row rules | Found |
| Planted: a `staff` table anyone can join | Found |

This run used a copy of `live.mts` that asks the database directly. The original starts the AWS CLI for each query and did not finish within two minutes.

## Other checks

- The translated output of all three samples, checked with no help from the translation, gives the same user IDs and the same grid.
- It runs in Chromium, in a worker, with the same findings.
- We broke the new code on purpose in 12 ways. The tests catch all 12. Five got through at first, so the tests were extended.
- 30 of 32 public repos ran again without a crash or a false *Looser*.

## Mistakes of ours that this found

- **A leaking view was missed.** Our simulation always made views follow row rules. Amplify leaves a view alone when it says `security_invoker = false`, so strangers can read everything through it.
- **Admin tables were misread.** We gave every test person a row in `admins`, which made everyone an admin. Tables that admins may read looked open to all, and a list anyone could join looked private. This affected Supabase projects too.

## Not covered

- A deployed backend. The check reads migrations, so a change made by hand there does not show.
- Real public Amplify projects. We have not looked for any.
- Admin tables under unusual names.
