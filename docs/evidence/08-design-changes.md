# 08: The five changes the design needs

Run on 2026-12-23. The changes are listed in `docs/CODE-CHANGES.md`. Nothing was deployed and nothing was spent.

## Against Amplify's local backend

**Coming back after the move.** We downloaded Crewboard's zip, unpacked it, and added two migrations. The second one opened a table that the first one had created. We then read the folder back and tested both.

| Check | Result |
|---|---|
| Permissions, simulation against Amplify | 78 of 78 match |
| Permissions the second migration opened | 4 predicted, the same 4 open on Amplify |

**The site's database.** We called the site's own server code against its migration.

| Check | Result |
|---|---|
| Live check: never run, running, done, waiting, failed, stopped partway | Right state each time, always the same shape |
| Four visitors starting a live check at once | One started |
| A shared result with 3,000 names of 150 random letters | 627 KB sent, came back the same |
| Two tables and six functions, with the public key | All refused |

## In Chromium

For all three samples: check, build the zip, read it back, and test two later migrations. Every answer matched the tests. An endless loop in a migration was stopped.

## Automated tests

148 pass. We also broke the new code on purpose in 25 ways. The tests catch 24. The last one changes nothing: it removes a line that Amplify's defaults already cover.

## What the checks found

- The database limit on shared results applied *before* compression, not after. A large result would have been refused even with a higher request limit. Both limits are raised, and a daily total of 100 MB was added.
- A function missing from `samelocks.json` would have gone untested without a word. The engine now asks the database which functions exist.
- 30 of 32 public repos tried again ran without a crash. None had an open table with one owner, so they say nothing about change 5.

## Not covered

- The fix for an open table, on a real Supabase project. It was tested in our simulation of one.
- The site's database on real AWS. The site has not been deployed.
- Safari and phones.
