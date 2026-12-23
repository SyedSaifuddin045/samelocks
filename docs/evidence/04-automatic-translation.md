# Automatic translation against a real Amplify backend

Date: 2026-12-23. Amplify local backend image 1.2.1. Input: `samples/crewboard` (our own sample, 3 migrations, 5 tables).

The engine wrote every migration. Nothing was edited by hand. Real users signed up through Amplify and called its Data API.

| Check | Result |
|---|---|
| Generated migrations applied | 4 of 4 |
| Permissions matching the browser simulation (5 tables x 4 actions x 3 people) | 60 of 60 |
| Same, after accepting the suggested owner-only rule for `invoices` | 60 of 60 |
| Permissions looser than the original | 0 |
| `complete_signup()`: stranger / first call / second call | 401 / 204 / 204, one profile row |
| Engine tests | 17 of 17, including two sabotaged translations the checker must catch |

Repeat it: write the output of `translate()` to a `migrations/` folder beside an `amplify.jsonc`, run `aws amplifygen3 local run`, then `node packages/engine/test/live.mts samples/crewboard/supabase/migrations`.

## Not covered

- Views and functions are translated but their access is not in the permission grid.
- Each person is tested on the owner's rows only. A role such as "admin" is not played.
- Insert is tested for a row that names the owner. A user inserting a row for themselves is covered by the owner case.
- Only our own sample and small test patterns so far. No third-party project yet.
- Local backend only. The cloud backend is a later milestone.
