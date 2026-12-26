# Connecting a database

24 December 2026. Asked for by the owner: people whose code is private, or not on GitHub, could not use the check.

## What was built

One read-only question (`LIVE_QUERY` in `packages/engine/src/live.ts`) asks Postgres how its tables, functions and access rules are set up, and gets SQL back. The engine checks that SQL like any other app. It reads the catalog only, never rows.

- **Database link:** the server connects, asks and hangs up. `packages/server/src/database.ts` allows public addresses only, needs an encrypted connection, and uses a read-only transaction with time limits.
- **Copy and paste:** the person runs the question themselves and pastes the answer. Nothing is sent.

## Compared with a real server

Postgres 16 in Docker, over TLS. Each app was loaded, read back with the question, checked, and compared with the check of its own files. `packages/server/test/live-database.mts` does it again.

| App | Kind | Same |
|---|---|---|
| Crewboard | Supabase | 63 of 63 |
| Team roles | Supabase | 83 of 83 |
| Chat | Supabase | 36 of 36 |
| Column grants | Supabase | 27 of 27 |
| Custom roles, partitions, views | Postgres | 54 of 54 |
| Notes | Amplify | 24 of 24 |
| **Total** | | **287 of 287** |

The first run was 53 of 54 for the Postgres app: permission to use a sequence was missing from the answer. That was fixed.

## Not tested

- A live Supabase, Neon or Amazon RDS database. The Supabase cases ran on plain Postgres with Supabase's roles added by hand.
- Whether each host's SQL editor shows the whole answer in one box.
- We encrypt the connection but do not check the server's certificate.

## On AWS

24 December 2026, commit `319c4b1`, first on the preview and then on the live site, with the same results:

- Private addresses, unknown hosts and other kinds of database are refused with the right message.
- A pasted answer from a real Postgres 16 server gives "Anyone can change your invoices."
- The step by step check, a public GitHub project, the phone layout and links without a page reload all work.
- **Not proven:** a successful connection from AWS to a real database. An address that does not answer ends after about 9 seconds with a clear message.
