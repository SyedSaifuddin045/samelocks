# 06: Crewboard on real AWS

Run on 2026-12-23 in `us-east-1`, on the free Basic plan, in the `preview` environment only. The owner approved it after a cost check.

## How it was deployed

SameLocks generated the download from the Crewboard sample, with the suggested invoice rule accepted. It was unpacked over the sample in a clean folder and deployed with one command from the generated guide:

```console
$ aws amplifygen3 deploy --app samelocks-crewboard -e preview
  ✓ Migrations applied in 22s (4 applied)
  ✓ Built in 6.0s
  ✓ Deployed in 1.2s
```

The deployment waited in a queue first, while AWS created the database.

## Results

| Check | Result |
|---|---|
| Every permission, against the simulation | 63 of 63 match |
| Looser than the original | 0 |
| The live check, with two ordinary accounts | 60 of 60 table permissions, twice |
| `complete_signup()` | Refused when signed out; safe to call twice |
| The app in a Chromium browser | Sign up, save data, sign out, wrong password refused, sign in, still signed in after a reload |
| AWS's own check, `db lint` | No access problem; 5 warnings carried over from the original: 4 missing indexes and 1 function setting |

## What went wrong

The first full run stopped partway. Each cloud `db query` checks its client against a registry, and one of those checks timed out. `live.mts` now makes fewer calls and retries that error. The second run met the same timeout and finished.

A full run takes about 6 minutes, nearly all of it spent on those checks. The live check does not use them. It took 16 to 18 seconds from India; it has not been timed from inside AWS.

## Cost

Expected cost: $0. Logs for the whole account came to about 0.15 MB in the two hours around the test, against a free 5 GB a month. Amplify still showed 0 database hours just after the test, but that figure lags by about an hour.

## Not covered

- The production environment.
- Team roles and Chat on real AWS.
- Safari and phones.
