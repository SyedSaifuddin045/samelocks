# SameLocks

**You moved your app to AWS. Do the locks still work?**

AI app builders such as Lovable and Bolt often produce React apps with a Supabase backend. Moving one to AWS Amplify means rewriting its database, access rules and login code. One mistake, and customers can read each other's data.

SameLocks translates that backend for Amplify. Then it attacks the original and the translated databases side by side, as different people, and compares every result.

> **One rule blocks the result: nobody may gain access they did not have before.**

## Status

**Live: https://samelocks.amplify.app.** No login or AWS account is needed. The site runs on the free Amplify plan, and the Crewboard sample is deployed on real AWS for the live check. No outside developer has tried it yet: see the [guide for testers](docs/TESTING.md).

**Demo video: https://youtu.be/wUSrCGJIu98** (2 min 35 s)

## How it works

1. **Read.** Find the tables, access rules, logins and other backend features in the app's code.
2. **Translate.** Rewrite the SQL for Amplify, with a reason for each change. No AI is involved, so the same input gives the same output.
3. **Attack.** Load both versions into in-memory Postgres databases. Try to read, add, change and delete rows as a stranger, the owner, another user and an admin.
4. **Compare.** Give every permission a verdict.
5. **Take it.** Build a zip with the migrations, Amplify settings, patched app files and a step-by-step guide.

| Verdict | Meaning |
|---|---|
| Same | The result matches the original |
| Stricter | Someone lost access; reported so you can decide |
| **Looser** | Someone gained access; the download is refused |
| Not tested | We could not test it, so it never counts as a pass |

A second report, **Nothing lost**, lists every backend feature found, such as file storage, live updates and scheduled jobs. Each one is marked *Carried over*, *Changed*, *Needs you* or *Could not read*.

The engine can also report who can get in today, and test whether a new migration lets anyone new in. See [access checks](docs/access-checks.md).

The engine is designed to run in the visitor's browser, so checking an app needs no AWS account. AI agents and scripts can use it too, through one web request or a command line. See [agent access](docs/agent-access.md).

## Three ways to show it your app

| Way | What happens |
|---|---|
| GitHub link | We read the code of a public project. We never run it. |
| Database link | Our server connects once to a public Postgres database, over an encrypted connection, and reads how it is set up. It never reads rows, and the link is never saved. |
| Copy and paste | You run one read-only question in your own database and paste the answer. Nothing leaves your browser. |

The last two see the database only, not the app's code. See [what was tested](docs/evidence/13-connect-a-database.md).

## Let your AI agent check it

Give your agent this line, or keep it in `AGENTS.md` or `CLAUDE.md`. `SITE` is the address of the site.

> Before you apply a database migration, read `https://SITE/llms.txt` and check it with SameLocks. Do what "next" says in the answer. Only "clear" means it passed.

1. The agent sends the earlier migrations and the new one to `POST /api/check`. For a public GitHub repo, it can open `/api/check?repo=github.com/OWNER/NAME` instead.
2. The answer has a `status`, what is wrong, a fix where we tested one, and what to do `next`.
3. The agent fixes the SQL and asks again, or shows you what only you can decide.

| Status | What the agent does |
|---|---|
| `problems` | Fixes the SQL and checks again |
| `review` | Shows you what is open, and asks |
| `incomplete` | Tells you what was not tested. Not a pass. |
| `failed` | Corrects the SQL, because it did not run |
| `not_checked` | Says so. The check did not run. |
| `clear` | Carries on. This is the only pass. |

The page `/agents` on the site shows all of this with a real example. There is also a [skill file](docs/agents/SKILL.md).

**To keep the code on your computer**, run the same check from a copy of this repo. It is not on npm yet.

```bash
npm install && npm run build:check
node packages/cli/dist/samelocks.mjs check /path/to/your/project
```

## What we have tested

| Check | Result |
|---|---|
| Three translated samples against Amplify's local backend | 182 of 182 permissions match, none looser |
| Crewboard deployed on real AWS | 63 of 63 permissions match, none looser |
| Full check in a Chromium browser | Under 1 second per sample |
| The moved Crewboard sample, used in a browser | Sign up, save data, sign out and sign in work |
| 41 public repos | 32 could be checked; 12 passed in full |

Most of the other public repos were blocked because their own SQL does not load from scratch, or because some permissions could not be tested. We saw no false pass, but we have no answer key to prove there are none.

Full results: [backend checks](docs/evidence/05-backend-complete.md), [real AWS](docs/evidence/06-real-aws.md) and [access checks](docs/evidence/07-access-checks.md).

## Try it

You need Node.js 24 or later. No AWS account is needed, and it costs nothing.

```bash
git clone https://github.com/SyedSaifuddin045/samelocks.git
cd samelocks
npm install
npm test
```

Check a sample from the command line:

```bash
node samples/check.mts crewboard
```

You can also use `team-roles` or `chat`. Crewboard reports 12 stricter permissions because its `invoices` table was left open on purpose. SameLocks locks it for everyone, then suggests a rule that lets owners back in.

## What it does not do

- Move existing data or user accounts.
- Convert file storage, live updates, scheduled jobs or Edge Functions. It lists them, with a next step for each.
- Read apps that are not React with Supabase migrations, or private repos.
- Click through your pages. It checks access rules and accounts for features by reading code.

The browser databases are a simulation of Supabase and Amplify. They matched Amplify's local backend on all three samples, and a deployed one on Crewboard. Safari itself and real phones are also untested; its engine, WebKit, and phone-sized windows pass.

## What is in this repo

| Folder | Contents |
|---|---|
| [`packages/engine`](packages/engine) | Translation, attack, comparison, code patch and download |
| [`packages/server`](packages/server) | Reads public repos, saves results and runs the live check |
| [`samples`](samples) | Three sample apps, written by hand for this project |
| [`site`](site) | The website, its tests and its database: see its [README](site/README.md) |
| [`docs`](docs) | [Test evidence](docs/evidence), [design](docs/design/DESIGN.md), [how access is checked](docs/access-checks.md) and [access for AI agents](docs/agent-access.md) |

## Built with the Amplify skill

We build with the `aws-amplify` skill from the AWS Agent Toolkit. The evidence folder has the [installation](docs/evidence/01-install.md), [first deployment](docs/evidence/02-first-deploy.md) and [local backend test](docs/evidence/03-local-backend-test.md).

## Related work

- AWS's `launch-with-aws` skill moves Lovable, Bolt and Replit apps to AWS. For Supabase apps, its documentation says the database, logins, storage and live updates stay where they are. SameLocks covers the database and login part.
- Dati Labs [tested this kind of move by hand](https://dev.to/dati-labs/reinvent-2026-um-app-feito-com-supabase-consegue-ir-para-o-novo-amplify-3p69) (in Portuguese). SameLocks automates that kind of check.

Made for the AWS [Amplify Your Ideas](https://builder.aws.com/build/hackathons/f6996585-e410-3e91-911c-cffaf779e7ae/amplify-your-ideas) hackathon. SameLocks is not affiliated with AWS, Supabase, Lovable, Bolt or Replit.

## Licence

[Apache-2.0](LICENSE)
