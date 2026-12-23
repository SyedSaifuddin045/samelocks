import { strToU8, zipSync } from 'fflate'
import type { CodeFile } from './scan.ts'
import type { FullReport } from './index.ts'
import { MOVE_FILE, saveMove } from './moved.ts'
import type { Status } from './types.ts'

const LABEL: Record<Status, string> = { 'needs-you': 'Needs you', 'could-not-read': 'Could not read', changed: 'Changed', carried: 'Carried over' }
const cell = (s: string) => s.replaceAll('|', '\\|').replace(/\s+/g, ' ')
export const safeName = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'my-app'

export async function bundleFiles(name: string, r: FullReport): Promise<CodeFile[]> {
  if (Object.values(r.verdicts).includes('looser')) throw new Error('Blocked: this translation would let someone do something they could not do before.')
  const app = safeName(name), { counts, rows, found } = r.checklist
  const verdicts = Object.values(r.verdicts), count = (v: string) => verdicts.filter((x) => x === v).length
  const config = {
    name: app, env: { production: {}, preview: {} },
    deploy: { install: 'npm install', build: 'npm run build', output_directory: 'dist' }, spa_fallback: '/index.html',
    backend: { auth: { appName: app, emailAndPassword: { enabled: true } } },
  }
  const nothingLost = [`# Nothing lost`, '', `${found} backend features found: ${counts.carried} carried over, ${counts.changed} changed, ${counts['needs-you']} need you, ${counts['could-not-read']} could not be read.`, '',
    'This accounts for features by reading the code. It does not click through your pages.', '',
    ...(['needs-you', 'could-not-read', 'changed', 'carried'] as const).flatMap((s) => { const list = rows.filter((x) => x.status === s); return list.length ? [`## ${LABEL[s]} (${list.length})`, '', '| Feature | Where | What to know |', '|---|---|---|', ...list.map((x) => `| ${cell(x.what)} | ${x.file}:${x.line} | ${cell(x.why)} |`), ''] : [] })].join('\n')
  const access = ['# Access check', '', `${verdicts.length} permissions compared on a simulated copy of each database: ${count('same')} the same, ${count('stricter')} stricter, ${count('looser')} looser, ${count('untested')} not tested.`, '',
    ...(r.passed ? [] : ['**This is not a pass.** Some permissions were not tested. Check them by hand.', '']),
    '## Who could get in before the move', '', ...(r.today.complete ? [] : ['Some of the original SQL did not load, so this list is incomplete.', '']),
    '| What | Kind | Finding |', '|---|---|---|', ...r.today.things.map((t) => `| ${cell(t.name)} | ${t.kind} | ${cell(t.why)} |`), '', '## Every permission', '',
    '| Permission | Before | After | Verdict |', '|---|---|---|---|', ...Object.entries(r.verdicts).map(([k, v]) => `| ${k} | ${r.source[k]?.result ?? 'untested'} | ${r.target[k]?.result ?? 'untested'} | ${v} |`), ''].join('\n')
  const guide = `# Move ${name} to AWS Amplify

You need the AWS CLI, signed in, and Docker for the local test.

1. **Copy** everything in this folder over your project. Files with the same name are replaced, so commit your work first.
2. **Install:** \`npm install\`
3. **Read** NOTHING-LOST.md and deal with the *Needs you* rows.
4. **Test on your machine:** \`aws amplifygen3 local run\`
   This starts a copy of the backend, applies the migrations and opens your app. It costs nothing.
5. **Try it** with two accounts. Data and users are not copied, so sign up again.
6. **Deploy a preview:** \`aws amplifygen3 deploy\`
   This creates resources in your AWS account. Check the pricing page for your plan first.
7. **Go live** when the preview is right: \`aws amplifygen3 deploy -e production\`

**Keep \`samelocks.json\`** in the repo, and do not edit the migrations we wrote. With both, SameLocks can check each new migration you add later.
${r.patch.notes.some((n) => n.what === 'build settings') ? `
## Build settings

Your Vite config could not be changed automatically. Add this to it:

\`\`\`ts
define: {
  'import.meta.env.AMPLIFY_BACKEND_URL': JSON.stringify(process.env.AMPLIFY_BACKEND_URL ?? ''),
  'import.meta.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY': JSON.stringify(process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY ?? ''),
},
\`\`\`
` : ''}`
  return [
    { path: 'GUIDE.md', text: guide }, { path: 'NOTHING-LOST.md', text: nothingLost }, { path: 'ACCESS-CHECK.md', text: access },
    { path: 'amplify.jsonc', text: `${JSON.stringify(config, null, 2)}\n` },
    { path: MOVE_FILE, text: `${JSON.stringify(await saveMove(r.translation), null, 2)}\n` },
    ...r.translation.files.map((f) => ({ path: f.path, text: f.sql })), ...r.patch.files,
  ]
}
export const zip = (files: CodeFile[]): Uint8Array => zipSync(Object.fromEntries(files.map((f) => [f.path, strToU8(f.text)])))
