import { attack, compare } from './attack.ts'
import { readFacts, today, type Today } from './exposure.ts'
import { patchCode, type Patch } from './patch.ts'
import { checklist, type Checklist, type CodeFile } from './scan.ts'
import { loadSource, loadTarget, type LoadError, type World } from './simulate.ts'
import { unsupported } from './rules.ts'
import { parseFile } from './sql.ts'
import { translate } from './translate.ts'
import type { Grid, SqlFile, Translation, Verdict } from './types.ts'

export * from './types.ts'
export { bundleFiles, zip } from './bundle.ts'
export { testChange, type ChangeInput, type ChangeNote, type ChangeReport, type ChangeVerdict } from './change.ts'
export type { Exposure, Level, Today } from './exposure.ts'
export { attack, checklist, compare, loadSource, loadTarget, patchCode, translate }
export type { Checklist, CodeFile, LoadError, Patch }

export interface Report {
  translation: Translation
  /** Who can get into the original app now, before any move. */
  today: Today
  source: Grid; target: Grid
  verdicts: Record<string, Verdict>
  errors: { source: LoadError[]; target: LoadError[] }
  /** True only when both databases loaded, nothing got looser and nothing went untested. */
  passed: boolean
}
export interface FullReport extends Report { checklist: Checklist; patch: Patch }
export type Progress =
  | { stage: 'translated'; translation: Translation; checklist: Checklist }
  | { stage: 'today'; today: Today }
  | { stage: 'cell'; side: 'source' | 'target'; key: string; cell: Grid[string] }
export interface Input { sql: SqlFile[]; code?: CodeFile[]; acceptOwnerPolicies?: string[] }

/** Code that cannot run here is skipped quietly. If it also sets access rules, the picture of today is incomplete. */
const skippedRules = async (files: SqlFile[]) => (await Promise.all(files.map(parseFile))).flat().some((s) => s.kind === 'DoStmt' && !!unsupported(s) && /\b(policy|grant|revoke|row\s+level)\b/i.test(s.text))

export async function check(files: SqlFile[], opts: { acceptOwnerPolicies?: string[]; onTranslated?: (t: Translation) => Promise<void>; onToday?: (t: Today) => void; onCell?: (side: 'source' | 'target', key: string, cell: Grid[string]) => void } = {}): Promise<Report> {
  const a = await loadSource(files)
  let b: World | undefined
  try {
    const translation = await translate(files, { ...opts, source: a })
    await opts.onTranslated?.(translation)
    const ids = new Set(Object.keys(translation.userIds))
    b = await loadTarget(translation.files)
    const facts = await readFacts(a, ids)
    const source = await attack(a, ids, translation.callables, (k, c) => opts.onCell?.('source', k, c))
    const now = today(facts, source, translation.callables, !a.errors.length && !(await skippedRules(files)))
    opts.onToday?.(now)
    const target = await attack(b, ids, translation.callables, (k, c) => opts.onCell?.('target', k, c))
    const verdicts = compare(source, target), all = Object.values(verdicts)
    const passed = !a.errors.length && !b.errors.length && all.length > 0 && !all.includes('looser') && !all.includes('untested')
    return { translation, today: now, source, target, verdicts, errors: { source: a.errors, target: b.errors }, passed }
  } finally { await Promise.all([a.db.close(), b?.db.close()]) }
}

/** Everything the page needs, from the text of a project. */
export async function run({ sql, code = [], acceptOwnerPolicies }: Input, tell: (p: Progress) => void = () => {}): Promise<FullReport> {
  let list!: Checklist
  const report = await check(sql, {
    acceptOwnerPolicies,
    onTranslated: async (translation) => { list = await checklist(code, sql, translation); tell({ stage: 'translated', translation, checklist: list }) },
    onToday: (t) => tell({ stage: 'today', today: t }),
    onCell: (side, key, cell) => tell({ stage: 'cell', side, key, cell }),
  })
  return { ...report, checklist: list, patch: patchCode(code, report.translation) }
}
