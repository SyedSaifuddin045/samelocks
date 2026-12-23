# 10: Any Postgres app

Run on 2026-12-23 and 24. Nothing was deployed and nothing was spent.

## Against a real Postgres server

`packages/engine/test/live-postgres.mts` loads an app's SQL into Postgres 16 as an ordinary role that owns it, logs in as the app's own role, and makes the same attempts. The server ran on this computer without a network.

| Apps | Permissions that match |
|---|---|
| 3 we wrote, one of them also connecting as the owner | **168 of 168** |
| 54 public projects | **3,836 of 3,836** |

- The public projects are those from a sample of 121 files that load in full. In 65 cases the simulation gave no answer, so there was nothing to compare.
- 8 more did not load on the server, so they were not compared. Three need the `vector` extension, which that server lacks. The others stopped on server permissions, a function their host provides, or a setting from a newer Postgres.
- Tables, views and self-promotion are compared. Function calls are not.

## Other checks

- All 121 files ran without a crash. For 37 of them the tables are in another file, and the check says so.
- 31 public repos, from address to result: no crash. 22 were checked as Postgres apps and 2 went to the Supabase check. 7 were refused with a reason: 4 too large, 2 without rules in the repo, 1 not Postgres.
- It runs in Chromium, in a worker.
- The fixes were run on a real server exactly as offered, for an unknown role and for the owner. Afterwards a company saw its own row, and others saw none.
- Results for the three Supabase samples are identical to the version before this work.
- We broke the new code on purpose in 28 ways. The tests catch 27. The other is a second safeguard and changes nothing.

## Mistakes of ours that this found

- Neon projects often leave out their grants, because the host makes them. We called those tables private. We now assume full access and say so.
- Files that turn on row rules for tables made elsewhere were reported as having no row rules.
- Fixes named a role that exists only in our copy when the app's role was unknown, or was the owner. They would have failed on a real database. Our test had hidden it by editing the fix before running it.
- A column with a JSON check got a made-up value it could not hold, so its table went untested.

## Not covered

- A deployed database on Neon or RDS. The check reads SQL files, so changes made by hand do not show.
- Tables outside the `public` schema. They are listed, not attacked.
- Apps where each person has a database login of their own.
- Rules written only in ORM code.
