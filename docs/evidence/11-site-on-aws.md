# 11. The site on AWS

24 December 2026. Commit `4487340`, on the free Amplify Basic plan.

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

## The web check for AI agents, on the preview

24 December 2026, on the free plan. First on the preview, then published the same day as commit `48892ad` and asked again there, with the same answers. The runaway SQL was only tried on the preview.

| Asked | Answer | Time |
|---|---|---|
| Crewboard with a new table and no row rules | `problems` | 5.7 s |
| The same with the rule added | `clear` | 3.2 s |
| Crewboard as it is | `problems`: invoices | 2.5 s |
| SQL that does not run | `failed` | 2.8 s |
| Crewboard moved to Amplify | `problems`: invoices was open before | 3.2 s |
| A public GitHub repo, twice | `review`, and the saved answer the second time | - |
| SQL that never ends, and SQL that fills memory | `not_checked`, stopped after 15 s. The site kept working. | 16 s |

**A fault that only showed on AWS:** at first every check was stopped. An ordinary one adds up to 1.3 GB there, against 0.5 GB on a Mac, and our limit was 1 GB. The servers have 2.5 GB, so the limit is now 1.6 GB.
