# 12. Full test before the first testers

24 December 2026. The live site (commit `48892ad`) was tested end to end and reviewed for design and frontend. The faults found were then fixed and tested on a laptop. The fixes, commit `ff3c27a`, were deployed to the preview, tested there, and published the same day.

## Tested on the live site

| What | Result |
|---|---|
| Crewboard at phone size in WebKit, Chat in Chromium, from the first page to the zip | Pass, about 4 seconds each |
| A public repo, `vercel/nextjs-subscription-payments` | Read and checked, 60 permissions compared, none looser |
| The web check: an open table, the same table locked, and SQL that does not run | `problems`, `clear` and `failed`, as they should be |
| The live attack on Crewboard | Finished in 8 seconds |

The zips of all three samples, copied over their projects, install, type-check and build.

## Main faults, now fixed

- An old answer could stay on the page after the SQL or the repo had changed.
- A repo that failed once could not be checked again without a reload.
- Statements that were removed for Amplify were described as having "the same meaning".
- A very large repo was blamed on GitHub, after about a minute of retries.
- Long table names pushed the page sideways on phones.

## After the fixes

| Suite | Result |
|---|---|
| Engine, server, command line | 223, 42 and 9 pass |
| Site: unit and browser tests | 119 and 164 pass |

Of the 17 new browser tests, 16 fail on the old build, as they should. The other checks something that was already right.

Two tests that depend on timing failed once while the computer was overloaded, and passed when repeated: "stops SQL that never ends" and "reduced motion".

## After publishing, on the live site

| What | Result |
|---|---|
| 20 browser tests: all three samples in Chromium, WebKit and Firefox, and the main fixes | Pass |
| A shared result, saved and opened | Works, opened in about 1 second |
| The live attack on Crewboard | 60 of 60 matched |
| The web check: open table, locked table, broken SQL | `problems`, `clear`, `failed` |
| Links to the private repo | None found on the three pages that had them |

On the preview, 146 of the browser tests passed. The other 18 could not count there: 10 need a local proxy, 5 asked for agent checks after that day's limit was used up, 2 need the local stand-in for the database, and 1 expects the date that stand-in gives.

**Good to know:** all agent checks share 150 seconds of processor time in 24 hours. A day of heavy testing on the preview used it up.

## Not tested

- Real phones, Safari itself and screen readers.
- Many visitors at once.
