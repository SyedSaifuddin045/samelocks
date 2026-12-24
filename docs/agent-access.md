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
| SQL that fills the memory | Each simulated database may use 512 MB, and a check is stopped when it adds 1.6 GB. An ordinary one adds up to 1.3 GB on Amplify's servers, which have 2.5 GB. |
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

## On the site

| Part | Where | Notes |
|---|---|---|
| The page for agents and people | `site/app/agents/page.tsx` | Its example is real. `npm run samples -w @samelocks/site` records it again. |
| `/llms.txt` and `/agents/skill.md` | `docs/agents/`, filled in by `site/lib/agents.ts` | `https://SITE` becomes the site's address. |
| `/api/check` | `site/app/api/check/route.ts` | Runs `packages/cli/dist/check-worker.mjs`, which the site's build makes and sends along. |
| Reading repos | `site/app/api/repo/route.ts` | Has a daily budget of its own. When it is used up, the page says so and offers the samples. |
| Saved results | `site/app/r/[id]/` | Shows all three kinds, and says whether our server or the visitor ran the check. |

On `/change`, a change that only lets owners or admins do more is shown as a question, as it is in the answer for agents.

## When the command is published

`npx samelocks` is not on npm yet. Until it is, the command fails, and anyone could publish another package under that name. An agent that follows our advice would then run a stranger's code. So nothing on the site names it: not the page, not `/llms.txt`, not the skill, and not `/api/check`.

After publishing it:

1. Fill in `SITE` in `packages/cli/src/main.ts`, before publishing.
2. Run `npx samelocks check .` in an empty folder outside this repo, to see that npm has it.
3. Set `PUBLISHED` to `true` in `site/lib/agents.ts`. The page, both text files and the API then name the command. In `docs/agents/`, that text stands between `<!-- published -->` marks.
4. Update the test that looks for `npx` in `site/e2e/agents.spec.ts`, then deploy.

Serving the package from our own site instead does not work for everyone: npm 12 refuses packages from a web address unless the user allows them.
