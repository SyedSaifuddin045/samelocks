# 07: Who can get in today, and testing a change

Run on 2026-12-23, on one Mac. Nothing was created on AWS and the cost was $0. How the checks work: [access checks](../access-checks.md).

## Predictions against Amplify's local backend

We wrote risky migrations for two moved samples, predicted the result with `testChange()`, then applied them to a real local backend (image 1.2.1) and sent real requests.

| Sample | Permissions matching | Newly opened: predicted | Newly opened: Amplify |
|---|---|---|---|
| Crewboard | 81 of 81 | 5 | The same 5 |
| Team roles | 96 of 96 | 4 | The same 4 |
| **Total** | **177 of 177** | **9** | **9** |

The changes included a rule open to everyone, a helper function that always says yes, two views that ignore row rules, and a new table with its lock off.

**The leak the attack alone misses is real.** With a rule sharing finished jobs, another user read 0 of the owner's jobs while the job was quoted, and 1 once it was done. The attack showed no difference. The new check flagged the rule.

## Making yourself an admin

A test app with five role tables, some safe and some not, and the team roles sample were moved and attacked on two local backends.

| App | Permissions matching |
|---|---|
| Role test app | 95 of 95 |
| Team roles | 83 of 83 |

- All three attempts matched on every role table, including a trigger that quietly undoes the change.
- **The move itself could open a hole.** On Amplify, a new user added their own profile with `role: admin` and got `201 Created`. On our Supabase simulation the same attempt is refused, because the row already exists. SameLocks marked it *Looser*.
- 30 of the 32 public repos below could be read again. Three were flagged. We read their rules by hand: two were real holes, and one was a false alarm, a job title stored in `target_role`. That name no longer counts.

### The fix

The translation now adds a rule that keeps sign-up first ([how it works](../access-checks.md#keeping-sign-up-first)). We moved a harder version of the role test app to a new local backend.

| Check | Result |
|---|---|
| Permissions matching | 114 of 114, none looser |
| New user adds an admin profile before sign-up finishes | Refused |
| The same after sign-up finishes | Refused |
| A role table that was already open in the original | Still reported as open |

For this run, a scratch copy of `live.mts` set up rows with `psql` instead of the AWS command line, for speed. The attacks were still real requests.

An honest app still works. In a real browser, the replacement client signed up, found its profile, saved a change to it with `upsert`, signed out and signed in again. Adding a second row as admin was refused. The three samples do not need the new rule, so their migrations are unchanged.

## All samples, with the final code

These checks and the AWS work changed the same test script. After combining them, all three samples were moved to new local backends and attacked again.

| Sample | Permissions matching | Looser than the original |
|---|---|---|
| Crewboard, with the suggested invoice rule accepted | 63 of 63 | 0 |
| Team roles | 83 of 83 | 0 |
| Chat | 36 of 36 | 0 |
| **Total** | **182 of 182** | **0** |

Team roles has three more permissions than in [the earlier run](05-backend-complete.md): the three attempts to become an admin. Crewboard's migrations are identical to the ones [tested on AWS](06-real-aws.md).

## In a browser

A Vite build in the Chromium browser inside the Claude desktop app. The first check took 0.7 to 0.9 seconds per sample, and testing a change took 0.7 seconds. A change containing an endless loop was stopped at its time limit.

## Public projects

32 public repos were read in memory. As before, none is named.

| Result | Repos |
|---|---|
| Checked without a crash | 30 (2 were too large to read) |
| All SQL loaded | 21 of 30 |
| Harmless change (one new column) tried | 19: 11 *clear*, 8 *untested* because of gaps already there, none with a false alarm |
| Deliberately bad rule tried | 16, all caught |

Across the 30: 323 tables, views and functions, of which 127 were *unknown*. We have no answer key for these repos, so this does not show how many findings are right.

## Do the tests notice mistakes?

67 new tests. We broke the code on purpose in several ways, in scratch copies. Two breaks went unnoticed at first. One of them led us to a design flaw with tables that name two people, now fixed. Both are now caught. Seven breaks to the self-promotion check and its fix were all caught.

## Not covered

- A deployed Amplify backend, Safari and phones.
- A page for either check.
