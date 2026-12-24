# 11. The site on AWS

24 December 2026. Commit `08be47f`, on the free Amplify Basic plan.

**Live:** https://samelocks.amplify.app

## Tested on the live site

| What | Result |
|---|---|
| Check, share, open the shared link | Works. The result is saved in the site's own Amplify backend. |
| "Check it on AWS" against the deployed Crewboard | 60 of 60 table permissions matched, in 5 seconds (4 on the preview) |
| All three samples, from click to zip | Pass: Crewboard in Chromium, Team roles in WebKit, Chat in Firefox, and Crewboard at iPhone size in WebKit. 3.9 to 4.9 seconds. |
| A real public repo, `vercel/nextjs-subscription-payments` | Read from GitHub, checked, and its two public tables reported |
| Seven pages at 1440, 820 and 360 pixels wide | No sideways scroll, no page errors |
| Following links | The page never reloads, so results are kept |
| Unknown pages and unknown shared links | 404 |
| Database files for a first check | 4.60 MB, down from 14.96 MB |

The published version also passes all 122 browser tests and the unit tests (engine 180, server 18, site 91) on a laptop.

## Problems that only showed up on AWS

- **Links reloaded the page.** Amplify's Next.js adapter answered requests for part of a page with the whole page. `site/scripts/amplify-routes.mjs` corrects the routes after each build.
- **Uploads failed.** The CLI allows 10 seconds to send the whole build unless `--cli-connect-timeout` is higher.
- **Large files were not compressed.** We now compress them ourselves during the build.

## Not tested

- Safari itself, real phones and screen readers. WebKit is Safari's engine, not Safari.
- Many visitors at once.
