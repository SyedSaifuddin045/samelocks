# Evidence 03: does the browser simulation match Amplify?

- **Date:** 2026-12-23
- **Backend:** Amplify's own local backend in Docker (PostgreSQL 17.12), started with `aws amplifygen3 local run`
- **Browser database:** PGlite 0.3.14 (PostgreSQL 17.5), run in Node for this test
- **Skill guidance used:** migration rules, text owner columns, testing policies through the Data API as owner, second user and signed out

## Result

One hand-translated schema, 3 tables x 4 actions x 3 people = 36 permissions, tested with real sign-ups, tokens and Data API requests.

| Simulation | Agreement with Amplify |
|---|---|
| Without Amplify's "RLS on by default" rule | 24 of 36 |
| With that rule | **36 of 36** |

## Supabase-style SQL on the real backend

| Statement | Result |
|---|---|
| Foreign key to `auth.users` | `relation "auth.users" does not exist` |
| `uuid` foreign key to `auth."user"` | Rejected: incompatible types `uuid` and `text` |
| Policy comparing `auth.uid()` with a `uuid` column | `operator does not exist: text = uuid` |
| Signup trigger on the users table | `permission denied for table user` |
| Policy calling `has_role(auth.uid(), ...)` with a `uuid` argument | `function public.has_role(text, unknown) does not exist` |
| Policy on `storage.objects` | `schema "storage" does not exist` |
| Adding a table to `supabase_realtime` | `publication "supabase_realtime" does not exist` |
| `pg_cron` | `permission denied to create extension` |
| View without `security_invoker` | Accepted, and Amplify sets `security_invoker=true` silently |
| Table without RLS | Accepted, and Amplify turns RLS on silently |

## What this does not show

- Automatic translation. The translated SQL was written by hand.
- A deployed cloud backend. This was the local one.
- PGlite in a real browser or on a phone.
- More than one schema.
