# SameLocks: design document

Written 2026-12-23. To produce the mockups, use [GUI-PROMPT.md](GUI-PROMPT.md). It contains everything the design agent needs; this file explains the decisions and is the reference for building the site afterwards.

## 1. What the design has to do

**Person:** Dana, a freelance developer moving a client's app to AWS. Dana's fear: "If I get one access rule wrong, customers see each other's data, and I find out from them."

**Second audience:** hackathon judges, who may give it a minute, may open it on a phone, and may never paste their own repo.

**The page's one job:** show, within a minute and without a login, whether anyone gained access during the move, and make the answer believable.

## 2. The idea: two keys, cut from the same rules

A locksmith plans a building with a chart: locks down the side, keys across the top, and a mark wherever a key opens a lock. That is already the shape of our data (things × actions × people), so the design uses the locksmith's own tools instead of dashboard cards.

**The signature is the key pair.** Each person has a ring with two keys, and a tag with their name. Each key has a round head, a collar, a grooved blade and a pointed tip, so it reads as a key before anyone reads a word. Every permission is a position on the blade, and a cut means "this opens". The original app's key sits above the Amplify key, with their cut edges facing.

- If the locks are the same, the two edges mirror each other.
- If someone gained access, a red cut appears on the lower key with nothing opposite it.
- A key with no cuts is a *blank*. It opens nothing, which is what a stranger should hold.

In Crewboard the stranger's original key has four cuts under `invoices`. On Amplify those four are gone. That picture is the product's story, and it is drawn from the report rather than illustrated.

**Two lock drawings go with it.** The *lock face* is a keyhole on a disc split down the middle, used for every permission. The *cutaway* shows the inside of a lock: a cut lets the pin drop to the line so it opens, and an uncut key leaves the pin blocking it. The cutaway explains one permission, on the home page and in the detail panel.

The current drawings are in [keys-and-locks.png](keys-and-locks.png), and their code is in [key-drawing.js](key-drawing.js). My first, flatter version was drawn from Crewboard's real results: [key-reference.png](key-reference.png). Rows 1 and 2 are the stranger and the owner. Row 3 adds an invented *looser* cut and an untested position. Row 4 is the phone size.

**Where the boldness stops:** the keys and locks are the only decorative-looking elements, and they are data. No generic padlock icons, shields, 3D, glow, gradients or texture.

## 3. What I took from the references

| Reference | Taken | Left out |
|---|---|---|
| [Contra gallery](https://contralabs.com/frontierdesign/gallery) | The strongest human designs there commit to one subject. *Off You Go* fills its hero with a covered car; *Broomwagon* uses one flat blue as structure. We fill ours with keys on one flat enamel colour. | Threatlane's near-black with acid green: the standard security look |
| [Vibrant](https://vibrant.design/) | Controls that behave like objects (the car climate panel), and a merge shown as a physical action (*Document Merge*). Our keys get cut, then slide together. | Realistic 3D and heavy shadows |
| [Aceternity UI](https://ui.aceternity.com/components) | Behaviour only: *Stateful Button* for "Check this app", *Compare* as the idea behind before/after, *Code Block* for SQL | Beams, sparkles, spotlights, globes, bento grids, glass. They are widely used and say nothing about access. |
| Locksmith key charts ([CISA system matrix](https://www.cisa.com/content/dam/cisa/Pagine/Header/Download/Cilindri/MK/Instructions_vol1_03.pdf), [Locksmith Ledger](https://www.locksmithledger.com/home/article/21095739/masterkeying-by-the-numbers)) | Keys as columns, locks as rows, cuts as data | Trade jargon. The interface never says "bitting" or "keyway". |

## 4. Colour

Colour carries meaning first. Brass always means "this opens".

| Name | Hex | Use |
|---|---|---|
| Nickel | `#DFE6E4` | Page background |
| Sheet | `#F6F9F8` | Chart, panels, text on enamel |
| Ink | `#10292D` | Text, buttons, links, focus ring on light |
| Enamel | `#0E4247` | The one deep band that holds the keys |
| Brass, bright | `#EDBB45` | Keys on enamel, primary button on enamel |
| Brass, deep | `#A87400` | "Opens" in chart cells on light surfaces, and the line under a link in a sentence. Shapes only, never text. |
| Stop red | `#BE1E1E` | *Looser*, and nothing else |
| Violet | `#4A3F9F` | *Stricter*, text values in SQL. Never a link or a button |
| Slate | `#4C6265` | Secondary text, "stays shut" outlines, *Not tested* hatching |

Measured contrast: ink on sheet 14.4, slate on nickel 5.1, violet on nickel 6.6, red on nickel 4.9, sheet on enamel 10.5, bright brass on enamel 6.2, deep brass on nickel 3.2 (enough for shapes, not for text).

There is no green. Green would invite "all fine", and the honest answer is often "fine, except these". A pass is stated in words and by matching shapes. The site has one light theme.

## 5. Type

All three families are free on Google Fonts, and I confirmed they load.

| Role | Face | Use |
|---|---|---|
| Statement | Special Gothic Expanded One | The H1 and the verdict only. Wide and heavy, like lettering stamped into a padlock. |
| Everything else | Special Gothic (400 to 700, width 75 to 100) | Body, buttons, headings. Use width 75 for chart column heads. |
| Names from the app | Sometype Mono | Table names, SQL, file paths. Never for decoration or labels. |

Scale: 13, 14, 16, 18, 22, 30, and a statement size of `clamp(34px, 5.2vw, 68px)` at line height 1.02. Body is 16/1.5, with lines up to 68 characters. Sentence case everywhere.

## 6. Layout

- 12 columns, content up to 1200px, gutters 24 (16 on phones). Spacing steps: 4, 8, 12, 16, 24, 40, 64, 96.
- Text is left-aligned. Sections differ in width: the enamel band runs edge to edge, the chart uses the full content width, reading text stays narrow.
- Radius: 6 for controls, 10 for sheets. No shadows, except on the detail drawer.
- One sheet per section. Never put a card inside a card. Lists are rows with dividers.

```
RESULT, 1440                                RESULT, 390
┌──────────────────────────────────────┐    ┌──────────────────┐
│ SameLocks     Crewboard   Check another│    │ SameLocks      ≡ │
├──────────────── enamel ───────────────┤    ├──── enamel ──────┤
│ Your locks still match.               │    │ Your locks still │
│ 51 permissions are the same …         │    │ match.           │
│ (Stranger) Another user  Owner        │    │ [Stranger][…][…] │
│ ▛▔▔▚▞▚▞▚▞▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▶ │    │ ▛▚▞▚▞▚▞▔▔▔▔▔▔▶  │
│      invoices  jobs  clients …        │    │  invoices  jobs  │
│ ▙▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▶ │    │ ▙▁▁▁▁▁▁▁▁▁▁▁▁▶  │
├───────────────────────────────────────┤    ├──────────────────┤
│ One table was already open + fix      │    │ Already open     │
│ Lock chart (full width)               │    │ Chart, 1 person  │
│ Nothing lost · What changed · Take it │    │ …                │
└───────────────────────────────────────┘    └──────────────────┘
```

## 7. The lock chart

Each cell is a small lock face, split down the keyhole: **left is the original, right is Amplify**. Filled brass means it opens; an outline means it stays shut. The shape alone gives the verdict, so it survives greyscale and colour blindness.

| Verdict | Lock face | Treatment |
|---|---|---|
| Same, opens | filled, filled | No frame |
| Same, shut | outline, outline | No frame |
| Stricter | filled, outline | Violet frame |
| **Looser** | outline, filled | Solid red tile, white lock, and the word "Looser" beside the row name |
| Not tested | hatched, hatched | Dashed outline and no keyhole. Never brass, never blank. |

"Same" has one exception: both sides can open yet show more rows after the move. The engine calls that *looser*, so the tile turns red and the detail says "1 row before, 3 rows after".

- **Columns:** Stranger, Another user, Owner, and Admin only when the app has one. Under each: Read, Add, Change, Delete.
- **Views and functions** have one action ("See rows", "Call"), so one plate spans that person's four columns.
- **Becoming an admin** gets its own short block under the chart, only when the app has a role column: "Change the role on their own row", "Add a row for themselves with that role", "Ask for the role at sign-up".
- **Order:** looser rows first, then not tested, then stricter, then the rest.
- **Phones:** one person at a time through tabs. Four columns, plates at least 44px tall. A tab shows a count when that person has changes.
- **Big repos** can have hundreds of rows: a "Changes only" switch, a name filter, and a sticky header.

## 8. Features and where they live

The app covers three moments: before, during and after the move. Items marked † were added by [CODE-CHANGES.md](../CODE-CHANGES.md), which sets the exact data each screen receives. They are all built. Read "What ended up different" there before coding.

| Feature in the code | Screen |
|---|---|
| Three bundled samples; public GitHub repo (`repoRoute`) | Home |
| Progress: translated, today, each cell (`onProgress`), stop, 90 s limit (`client.ts`) | Checking |
| Four verdicts, `passed`, counts | Result, top |
| Who can get in today: 7 levels, reasons, `complete` flag | "Who can get in today", and "Before the move" in the result |
| Fix for an open table in the original project † | "Who can get in today", "Close it now" |
| Suggested owner-only rule (`proposals`, `acceptOwnerPolicies`) | Result, beside the open table |
| Permission grid, row counts, refusal text | Result, chart and detail drawer |
| Attempts to become an admin | Result, under the chart |
| Nothing lost: 4 statuses, file and line, totals that balance | Result |
| Original and new SQL, with reasons | Result, "What changed" |
| Zip contents, guide, refusal when anything is looser | Result, "Take it" |
| Rules behind a *Looser* permission † | Result, "Do not use this translation" |
| Shareable result, never including SQL or code (`receiptRoutes`) | Share dialog, and shared page † |
| Live check on AWS (`probeRoutes`): last run, one fresh run every 10 minutes | "Check it on AWS" † |
| Test a new migration: 5 outcomes, notes, `new` and `removed` | "Try a change" |
| Coming back later with `samelocks.json` and new migrations † | "After the move" |
| Any Amplify project (`checkProjectInWorker`) or Postgres app (`checkPostgresInWorker`) | "Who can get in today", the same screen |
| How the simulation was checked, and its limits | "How we know" |

## 9. Copy rules

- Use the README's words: *Same, Stricter, Looser, Not tested*; *Carried over, Changed, Needs you, Could not read*.
- Call the two sides **Original** and **Amplify**.
- The headline on a pass is "Your locks still match." Use it only when `passed` is true. It never says "secure" or "safe".
- If anything is stricter, add "One is tighter." or "Some are tighter." Count tables, views and functions, not permissions.
- The line below gives the counts and what changed. Say "Nobody gained access and nobody lost it" only when every permission is the same.
- If something was already open before the move, the line below or the next section says so.
- Never write "secure", "safe" or "guaranteed". We compare access; we do not certify an app.
- Say near the result that this ran on simulated copies in the browser, and link to how well that matched real Amplify.
- A saved result is what the visitor's browser reported. The shared page says so and offers to run it again.
- Say that Crewboard's open table was planted.
- **Video:** the plan notes that third-party names may not appear in the video. The Crewboard path therefore avoids Supabase, Lovable and GitHub names and logos in headlines and controls. They can still appear in file paths, scanned names and the repo field, so frame those shots with care.

## 10. States

| Situation | What the screen does |
|---|---|
| Reading, translating, attacking | Real steps, real counts, a Stop button |
| Passed | Statement, keys, download |
| Passed, with stricter rows | Same, plus what got stricter and the suggested rule |
| Looser | The enamel band turns red, the statement says who gained what, and the download is replaced by the reason. It is a fault in our translation, so we never tell the user to fix their code. We list the rules and do not guess which one caused it. |
| Some permissions not tested | "Not a pass yet." Hatched plates. Download allowed, with a warning. |
| Original SQL did not load | File, line and statement; affected rows are *not tested*; nothing is called private |
| Stopped or timed out | "Nothing was proved either way", with a way to run it again |
| Browser cannot run it | The recorded sample result, labelled with its date |
| No table is unlocked | Says so, still lists what is open, and never says "safe" |
| A new migration lets someone in | Listed first, with the permission and the SQL |
| No `samelocks.json`, or a file we wrote was changed | What to put back, and where |
| `samelocks.json` cannot be read | Put back the copy from the download |
| Testing new migrations | Which one is being tested, how many are left, a Stop button |
| Amplify project with a refused file name | The file and the reason; nothing is called private |
| The live check failed and no earlier run finished | Says so, with the countdown and no chart |
| Rules behind a *Looser* result, with no file name or no rules found | Show the SQL without a file name; with no rules, show only who got in |
| Repo problems | The message under the field, the text kept, samples still offered |
| Live check running, cooling down, unavailable, never run | The last run with its date, or a plain "No check has finished yet" |
| Sharing refused or limit reached | The result stays on screen, with a plain reason |
| Sharing: before saving | Says that the app's name, its table names and what each lock did are saved, not SQL or code |
| Shared link not found | A short page with a way to run a check |

## 11. Motion

One orchestrated moment, on the checking screen: the original key gets its cuts, then the Amplify key gets its cuts, then the two slide 12px together and the statement appears. The check itself takes about a second, so results are paced over at most 2.5 seconds, with a Skip button. Cuts appear only from results that have already arrived.

Everything else is a 120 to 180 ms state change. With reduced motion, the finished state appears at once.

## 12. Quality bar

- Works at 360, 390, 820, 1440 and 1920 with no sideways page scroll. SQL scrolls inside its own box.
- The chart is a real table. Every plate is a button with a full label, such as "Stranger, read invoices. Original: opens. Amplify: stays shut. Stricter."
- Visible focus, touch targets of at least 44px, text contrast of at least 4.5, and shapes of at least 3.
- Progress is announced in batches, not once per cell.
- Key results also exist as plain HTML text, because a judge's tool may not run the engine.

### Which screen a repo leads to

`/api/repo` can return more than one kind. Check in this order:

| Returned | Go to |
|---|---|
| `moved` and Supabase migrations | Ask: what changed since the move, or the original again |
| `moved` only | "After the move" |
| Supabase migrations (`sql`) | "Who can get in today", then the comparison |
| `amplify` or `postgres` | "Who can get in today" |

A repo with both Supabase and Amplify migrations but no `samelocks.json` starts with the Supabase check.

### One screen for every kind of app

"Who can get in today" is **one page and one component**, whatever the app uses. The key, the list, the levels and the fix are always the same. Do not build a page per database, and do not ask people which kind they have: `/api/repo` works it out. Only these parts change:

| Part | Supabase | Amplify | Other Postgres |
|---|---|---|---|
| Above the list | Nothing | Nothing | `warnings`, and "Which role does your app connect as?" when `facts.roleFrom` is `assumed` |
| Where the fix comes from | `proposals[].original` | `fixes[].sql` | `fixes[].sql` |
| Where to run the fix | In Supabase | As a new migration | On the database, or as a migration |
| Next step | Move to Amplify | Try a change | Try a change |

- The role question offers `facts.otherRoles`, "The role that owns the tables" (`owner`) and "I don't know". "Check again" runs the check with `connectsAs`.
- When `problem` is set, show "Nothing was tested". It must not look like a pass.
- "Try a change" is also one page. Its hint names the kind of SQL to paste.

### Three ways in, and plain words (24 December 2026, asked for by the owner)

- **Three ways to show an app**, as tabs: GitHub link, Database link, Copy and paste. A database link is sent once by POST, never put in an address, never kept. Its result lives in this tab under a random id, so a refresh asks for it again.
- **Step by step** (`?slow=1`) is the same check, paced to be read: five steps, one try at a time. It never shows a result that has not arrived, and skipping is always possible.
- **Words people see:** "lock" for a permission, "try to get in" for attack, "the Amplify copy" or "version" for translation, "database change" for migration, "access rules" for row rules. Stranger, Another user, Owner, Same, Stricter, Looser and Not tested stay, and the first page explains each.
- **Space:** 120 px between sections, 88 px on tablets and 72 px on phones. The one form on the first page stands on a pale stretch of its own.

## 13. Not in the design

These are not built, so the mockup must not suggest them: accounts, pricing, dashboards or history, connecting to private repos (people can choose files from their computer instead), automatic pull requests, AI explanations, copying data or users, testimonials, customer logos and scores out of 100.
