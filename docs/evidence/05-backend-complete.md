# 05: Backend checks before the design

Run on 2026-12-23. Everything here ran on one Mac. Nothing was created on AWS and the cost was $0.

## Generated output against Amplify's local backend

The engine generated the migrations. A fresh local backend applied them. Real accounts then made real requests as each person.

| Sample | Permissions matching | Looser than the original |
|---|---|---|
| Crewboard, with the suggested invoice rule accepted | 63 of 63 | 0 |
| Team roles (includes an admin and database functions) | 80 of 80 | 0 |
| Chat | 36 of 36 | 0 |
| **Total** | **179 of 179** | **0** |

The first attempt at two samples needed fixes to the test script, not the engine. One is worth knowing: Amplify answers `409 WRITE_CONFLICT` both for a refused insert and for a duplicate row, so the script now clears the row first.

`complete_signup()`: refused when signed out, and safe to call twice.

## The moved app

- The generated zip was unpacked over each sample. All three installed, passed the type check and built with Vite. None mentioned Supabase in the built files.
- The Crewboard build ran in a real browser against the local backend: sign up, profile created, client and job saved, sign out, wrong password refused, sign in, still signed in after a reload.

## The engine in a browser

Tested in the Chromium browser inside the Claude desktop app.

| Sample | Vite build | Next.js 16 build (Turbopack) |
|---|---|---|
| Crewboard | 0.8 s | 0.8 s |
| Team roles | 0.7 s | 0.7 s |
| Chat | 0.7 s | 0.7 s |

- A script containing an endless loop was stopped at its time limit.
- This check found a real bug: bundlers did not ship the SQL parser's `.wasm` file. `worker.ts` now handles it.
- Next.js with `--webpack` does not build, because the parser imports `node:` modules. Use Turbopack, the default.

## The site's own server code

Run against a local backend with the site's migration.

- Saving and reading a result works. An unknown ID gives 404.
- With the public key, both tables and all five functions are out of reach.
- The live check matched 60 of 60 table permissions in 0.3 seconds, twice, and left the row counts as they were. A second request inside 10 minutes reused the first result.

## Public projects

41 public repos were read in memory. Their JavaScript was never run. As the plan requires, none is named here.

| Outcome | Repos |
|---|---|
| Checked to the end | 32 |
| No migrations in the repo | 7 |
| Too large | 1 |
| Ran out of time in our test script | 1 |

Of the 32 checked: 12 passed in full. In 21, all the SQL loaded on both sides. The other 11 have SQL that does not load from scratch, mostly because tables or files are missing from the repo. That blocks a pass.

Across all 32: 20,434 permissions listed and 13,552 tested. The rest are marked *not tested*.

*Looser* appeared 10 times, all in one repo with 307 loading errors, where some rules loaded on one side only. It was blocked. No false pass was seen. That is not proof that none exists: we have no independent answer key for these repos.

## Not covered

- Safari and phones.
- Anything with a database on real AWS.
- Password reset, magic links and social sign-in in the replacement client.
