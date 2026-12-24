# The SameLocks site

Checks whether an app that moved to AWS Amplify lets in anyone new. The check itself runs in the visitor's browser, in a Web Worker. This folder is a Next.js app and an npm workspace of the repo.

## Run it

From the root of the repo:

```bash
npm ci
npm run dev -w site
npm run build -w site
npm start -w site
```

Everything on the site works like this except the live check on AWS and shared links, which say that they are not set up. Always build with the `build` script, not `next build` alone, because it packs the database files first. Build with Turbopack, the default. `--webpack` breaks the SQL parser.

## Where things are

| Folder | What is in it |
| --- | --- |
| `app/` | Pages and three API routes. A page only arranges parts. |
| `views/` | The larger states of a page: running, result, who can get in today, a change |
| `components/` | The shared parts. While developing, `/parts` shows each one in every state. It is not in the production build. |
| `styles/` | `tokens.css` holds every colour, size and speed. The other files use only those. |
| `lib/` | Logic without markup: addresses, verdicts, errors and their recovery, the worker |
| `data/` | Recorded sample results, made by `npm run samples -w site` with the real engine |
| `generated/` | Compressed copies of the database files, made by `scripts/pack.mjs` before each build and never committed. A first check loads about 4.6 MB of them. |
| `migrations/` | The site's own two tables: saved results and live-check history |

## Environment variables

All are read on the server only, and none is needed to run the site.

| Name | For | Secret |
| --- | --- | --- |
| `AMPLIFY_BACKEND_URL` | Shared links and live-check history. Amplify sets it. | no |
| `PROBE_URL` | Backend address of the deployed sample that the live check attacks | no |
| `PROBE_KEY` | Publishable key of that backend | no |
| `PROBE_OWNER_EMAIL`, `PROBE_OWNER_PASSWORD` | A test account there that owns the test rows | password: yes |
| `PROBE_OTHER_EMAIL`, `PROBE_OTHER_PASSWORD` | A second test account there | password: yes |
| `SITE_URL` | Address of the site, read during the build, for the share image, `/agents` and `/llms.txt` | no |

Use test accounts that exist for this only. The live check needs a deployed Crewboard sample whose tables match `data/probe-plan.json`.

## Test it

```bash
npm test -w site                    # logic
npm run e2e -w site                 # builds the site, then uses it in real browsers
npx playwright install              # once, before the browser tests
```

The browser tests start the built site on port 4311, and a small stand-in for the database on port 4398 (`e2e/store.mjs`). They use no network and no AWS account. On a Mac, Firefox is given a home folder among the temporary files, because it stops with "Could not find profile folder" where it may not write to the real one. `playwright.config.ts` does this by itself.

## Deploy it

From this folder, on the free plan. The build also makes the files that `/api/check` runs, in `packages/cli/dist`.

```bash
export SITE_URL=https://samelocks.amplify.app # used in shared links, pictures and the instructions for AI agents
npx @aws-amplifygen3/adapter-nextjs && node scripts/amplify-routes.mjs
aws amplifygen3 deploy --prebuilt --env preview --region us-east-1 --cli-connect-timeout 100
```

The time limit covers the whole upload. The default of 10 seconds is too short for it.

The second command matters: without it, Amplify answers every link with a whole page, so links reload the page and results are lost. After a deploy, follow a link and check that the page does not reload.

## Pictures

`app/opengraph-image.png` and `app/apple-icon.png` are photographs of the real parts. To make them again, start `npm run dev -w site`, then run `node scripts/share-image.mts` in this folder.

## Licences

The site is Apache-2.0. The fonts in `app/fonts` are Special Gothic, Special Gothic Expanded One and Sometype Mono, each under the SIL Open Font License 1.1, with its licence beside it. The packages it is built from are MIT, except `@aws-amplifygen3/backend-client-js`, `@aws-sdk/credential-providers`, `@playwright/test` and `typescript` (Apache-2.0) and `@axe-core/playwright` (MPL-2.0, used only for tests).
