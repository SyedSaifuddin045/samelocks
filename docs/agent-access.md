# For AI agents: check a project without opening the site

An agent asks once and gets the whole answer, plus a link the user can open. There is no MCP server, no account and no AI in the check.

| Way | Runs on | Best for | Limit |
|---|---|---|---|
| `GET` or `POST /api/check` | Our server | Public repos, and agents that can only open a web address | A shared daily budget |
| `npx samelocks` | The user's computer | Private code, and checks while coding | None |
| `/check?repo=…` in a browser | The user's browser | When the budget is used up | None |

All three use the same engine. The first two give the same answer format, defined as `Answer` in `packages/engine/src/answer.ts`. What agents are told is in [agents/llms.txt](agents/llms.txt) and [agents/SKILL.md](agents/SKILL.md).

## Never a false pass

Only `clear` means everything was tested and nothing was found. Every other status, and every error, tells the agent not to say it passed.

## How overuse is held back

Our server runs strangers' SQL, and the free plan includes 5 hours of processor time a month. The site pauses when they are used up; it does not cost money.

| Threat | What stops it |
|---|---|
| Many requests, from one place or thousands | A budget for the whole site: 150 seconds of processor time a day for checks, 50 for reading repos. The most a check may use is taken out before it starts, so many at once cannot pass it. |
| SQL that never ends | Stopped from outside after 15 seconds. After two of those, that visitor waits an hour. |
| SQL that fills the memory | Each simulated database may use 512 MB, and a check is stopped when it adds 1 GB. |
| SQL that looks for our keys or files | It runs in a thread with no environment, on a simulated disk, with the code that could start a program removed. |
| The same repo again and again | One version of a repo is checked once, then answered from the saved result for 7 days. |
| Filling our database | 500 saved results a day, with a size limit on each. |

At most, checks and repos use about 1.7 of the 5 hours each month. The rest is for pages and builds.

**What this does not stop.** Someone can use up the day's budget for checks on our server. Then agents are told so, and are pointed to the command line and the browser, which keep working. A flood of ordinary page requests is AWS's to stop: every app has its firewall and network protection, but the free plan does not let us add limits of our own.

The limits for each visitor (6 a minute, 30 an hour) go by the address they send, which can be faked. They keep honest visitors from getting in each other's way. The daily budget is the real limit.

There is no login. It would slow agents down, the competition needs an app that works without one, and the budget holds with or without it.

## Privacy

- Files sent to `/api/check` pass through our server and are not kept.
- A link is made by itself only for a public repo without a new migration. Otherwise the agent must ask with `share: true`.
- A saved result holds names and verdicts. It never holds SQL, code or data.

## For the front-end agent

Nothing in `site/` was changed, apart from one new file in `site/migrations/`.

**When the branches meet:** `package.json`, `package-lock.json` and `packages/engine/package.json` conflict, because both sides added lines in the same place. Keep both sides, then run `npm install` to rebuild the lock file.

1. **Add the route** `site/app/api/check/route.ts`:

   ```ts
   import path from 'node:path'
   import { serverRpc } from '@samelocks/server'
   import { checkRoutes } from '@samelocks/server/check'
   export const maxDuration = 60
   export const { GET, POST } = checkRoutes(serverRpc(), { worker: path.join(process.cwd(), '../packages/cli/dist/check-worker.mjs') })
   ```

   `process.cwd()` must be the `site` folder. Check that on the first preview deployment.

2. **Ship the files it runs.** In `next.config.ts`:

   ```ts
   outputFileTracingIncludes: { '/api/check': ['../packages/cli/dist/check-worker.mjs', '../packages/cli/dist/*.wasm', '../packages/cli/dist/*.data', '../packages/cli/dist/*.tar.gz'] },
   ```

   Run `npm run build:check` in the repo's root before `next build`. It makes `packages/cli/dist`, which is not in Git.

3. **Use the budget for repos too.** In `site/app/api/repo/route.ts`, replace `repoRoute` with `repoRouteWithin(serverRpc())`. It adds one error, `daily_limit` (429).

4. **Show the new results on `/r/[id]`.** `GET /api/receipt` can now return a `CheckReceipt`, marked `version: 2`. The old shape is unchanged. A move of a project on someone's computer comes back as a `LocalMove`: the old shape, but with no repo to open again.

   | Field | Use |
   |---|---|
   | `check` | `today`: "Who can get in today". `change`: "Does this change let anyone in" |
   | `things` | The same levels as `today.things`, without the reasons |
   | `cells` | `today`: `[now]`. `change`: `[before, after, verdict]`, where null means it did not exist |
   | `status`, `complete` | Never show `incomplete` or `failed` as a pass |
   | `source.kind: 'local'` | A project on someone's computer. Its name is only what they called it. |
   | `ranBy` | `server`: "Checked by SameLocks". `visitor`: "Reported by the person who ran it", as now. Older results have none; treat them as `visitor`. |

5. **Open `/check?repo=…` ready to run.** Agents send people there when the budget is used up.

6. **Serve `/llms.txt`** from `docs/agents/llms.txt`, with `SITE` replaced by the site's address, and link to it from the page's footer.

7. **A section about the command line and AI agents.** Suggested words: "Check from your terminal, or let your AI agent do it", with `npx samelocks check .` and a button that copies: "Before applying any database migration, run `npx samelocks change <file> --json` and follow its `next`." Do not show the command until the package is published.

One difference to know about: when a change lets owners do more with their own rows, `testChange()` still says `opens`, but the answer for agents says `review`. Consider the same on `/change`.
