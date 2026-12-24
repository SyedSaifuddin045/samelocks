# samelocks

**Who can get into your app's data?** Find out before someone else does.

SameLocks loads your project's SQL into a simulated database on your own computer. It then attacks it as a signed-out visitor, a signed-in user and the owner, and tells you who got in.

```bash
npx samelocks check .
```

- Works with Supabase, AWS Amplify Gen 3, and Postgres apps that keep their access rules in the database.
- Never touches your real database, and uploads nothing unless you add `--share`.
- No account, no limits, and no AI: the same project gives the same answer.

| Command | What it answers |
|---|---|
| `samelocks check [folder or GitHub repo]` | Who can get in today? |
| `samelocks change <file.sql ...>` | Does this new migration let anyone in? |
| `samelocks move [folder] [--out new-folder]` | Is it safe to move from Supabase to Amplify? |

`move --out` writes only the files to copy over your project, with a `GUIDE.md` that says how. It is not a whole app, so that folder does not build by itself. Nothing is written unless the move is safe.

Add `--json` for scripts and AI agents.

| Exit code | Meaning |
|---|---|
| 0 | Everything was tested and nothing was found |
| 1 | Someone can get in who should not |
| 2 | A person should look at something |
| 3 | Not fully tested, or the SQL did not run |
| 4 | Not checked |

It needs Node.js 24 or later.
