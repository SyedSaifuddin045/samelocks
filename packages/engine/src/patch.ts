import { clientTemplate } from './template.ts'
import { SUPABASE_IMPORT, SUPABASE_PACKAGE, parseCode, walk, type CodeFile } from './scan.ts'
import type { Finding, SqlFile, Translation } from './types.ts'

/* eslint-disable @typescript-eslint/no-explicit-any */
type Ast = any
interface Edit { start: number; end: number; text: string }
const apply = (text: string, edits: Edit[]) => [...edits].sort((a, b) => b.start - a.start).reduce((t, e) => t.slice(0, e.start) + e.text + t.slice(e.end), text)
const DEFINE = `'import.meta.env.AMPLIFY_BACKEND_URL': JSON.stringify(process.env.AMPLIFY_BACKEND_URL ?? ''),
    'import.meta.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY': JSON.stringify(process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY ?? ''),`

function relative(from: string, to: string): string {
  const a = from.split('/').slice(0, -1), b = to.split('/')
  while (a.length && a[0] === b[0]) { a.shift(); b.shift() }
  return `${a.length ? '../'.repeat(a.length) : './'}${b.join('/').replace(/\.ts$/, '')}`
}

/** Adds the backend address to a Vite config, or returns null when its shape is unfamiliar. */
export function patchVite(text: string): string | null {
  const objects: Ast[] = []
  const result = (n: Ast): Ast => {
    if (n?.type === 'ObjectExpression') return n
    if (n?.type === 'CallExpression') return result(n.arguments[0])
    if (/^TS|Parenthesized/.test(n?.type ?? '')) return result(n.expression)
    if (n?.type === 'ArrowFunctionExpression' || n?.type === 'FunctionExpression') return n.body.type === 'BlockStatement' ? result(n.body.body.find((s: Ast) => s.type === 'ReturnStatement')?.argument) : result(n.body)
    return null
  }
  let ast: Ast; try { ast = parseCode(text) } catch { return null }
  walk(ast, (n) => { if (n.type === 'ExportDefaultDeclaration') { const o = result(n.declaration); if (o) objects.push(o) } })
  const [config] = objects
  if (!config) return null
  const define = config.properties.find((p: Ast) => p.type === 'ObjectProperty' && (p.key.name ?? p.key.value) === 'define')
  if (define && define.value.type !== 'ObjectExpression') return null
  const at = (define ? define.value.start : config.start) + 1
  return apply(text, [{ start: at, end: at, text: define ? `\n    ${DEFINE}` : `\n  define: {\n    ${DEFINE}\n  },` }])
}

export interface Patch { files: CodeFile[]; notes: Finding[] }

/** Rewrites only what must change: import paths, two settings, package.json and the Vite config. */
export function patchCode(code: CodeFile[], translation: Pick<Translation, 'signup'>): Patch {
  const app = code.filter((f) => /\.[jt]sx?$/.test(f.path) && !/(^|\/)supabase\/functions\//.test(f.path))
  const files: CodeFile[] = [], notes: Finding[] = []
  const users = app.filter((f) => SUPABASE_IMPORT.test(f.text) || /import\(\s*['"]@supabase\//.test(f.text))
  if (!users.length) return { files, notes }
  const root = users[0]!.path.includes('src/') ? users[0]!.path.slice(0, users[0]!.path.indexOf('src/') + 4) : ''
  const target = `${root}lib/amplify-client.ts`
  const note = (file: string, status: Finding['status'], what: string, why: string, line = 1) => notes.push({ file, status, what, why, line })
  files.push({ path: target, text: clientTemplate.replace('false /* samelocks:signup */', String(!!translation.signup)) })

  let leftover = false
  for (const f of app) {
    if (!/@supabase\/|SUPABASE/.test(f.text)) continue
    let ast: Ast; try { ast = parseCode(f.text) } catch { leftover = true; note(f.path, 'could-not-read', `file ${f.path}`, 'Change its Supabase import by hand.'); continue }
    const edits: Edit[] = []
    walk(ast, (n) => {
      const source = n.type === 'ImportDeclaration' || n.type === 'ExportNamedDeclaration' ? n.source : n.type === 'TSImportType' ? (n.argument?.literal ?? n.argument ?? n.source) : null
      if (source && SUPABASE_PACKAGE.test(source.value ?? '')) {
        if (/supabase-js$/.test(source.value)) edits.push({ start: source.start, end: source.end, text: `'${relative(f.path, target)}'` })
        else { leftover = true; note(f.path, 'needs-you', `import of ${source.value}`, 'This package is for server-rendered apps, which SameLocks does not convert yet.', n.loc.start.line) }
      }
      if (n.type === 'MemberExpression' && !n.computed && /SUPABASE/.test(n.property.name ?? '') && n.object?.object?.type === 'MetaProperty') {
        const name = /URL$/.test(n.property.name) ? 'AMPLIFY_BACKEND_URL' : /KEY$/.test(n.property.name) && !/SERVICE/.test(n.property.name) ? 'AMPLIFY_BACKEND_PUBLISHABLE_KEY' : null
        if (name) edits.push({ start: n.property.start, end: n.property.end, text: name })
      }
    })
    if (edits.length) files.push({ path: f.path, text: apply(f.text, edits) })
  }

  const vite = code.find((f) => /(^|\/)vite\.config\.[cm]?[jt]s$/.test(f.path))
  const patched = vite && patchVite(vite.text)
  if (vite && patched) files.push({ path: vite.path, text: patched })
  else note(vite?.path ?? 'vite.config.ts', 'needs-you', 'build settings', 'Pass AMPLIFY_BACKEND_URL and AMPLIFY_BACKEND_PUBLISHABLE_KEY to the browser build. GUIDE.md shows how.')

  const pkg = code.find((f) => /(^|\/)package\.json$/.test(f.path) && !/node_modules/.test(f.path))
  try {
    const json = JSON.parse(pkg!.text)
    json.dependencies = { ...json.dependencies, '@aws-amplifygen3/backend-client-js': '^1.0.0' }
    if (!leftover) delete json.dependencies['@supabase/supabase-js']
    json.dependencies = Object.fromEntries(Object.entries(json.dependencies).sort(([a], [b]) => (a < b ? -1 : 1)))
    files.push({ path: pkg!.path, text: `${JSON.stringify(json, null, 2)}\n` })
  } catch { note(pkg?.path ?? 'package.json', 'needs-you', 'package list', 'Run: npm install @aws-amplifygen3/backend-client-js') }
  return { files, notes }
}
export type { SqlFile }
