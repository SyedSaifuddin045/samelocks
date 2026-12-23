import { attack, compare } from './attack.ts'
import { patchCode, type Patch } from './patch.ts'
import { checklist, type Checklist, type CodeFile } from './scan.ts'
import { loadSource, loadTarget, type LoadError, type World } from './simulate.ts'
import { translate } from './translate.ts'
import type { Grid, SqlFile, Translation, Verdict } from './types.ts'

export * from './types.ts'
export { bundleFiles, zip } from './bundle.ts'
export { attack, checklist, compare, loadSource, loadTarget, patchCode, translate }
export type { Checklist, CodeFile, LoadError, Patch }

export interface Report {
  translation: Translation
  source: Grid; target: Grid
  verdicts: Record<string, Verdict>
  errors: { source: LoadError[]; target: LoadError[] }
  /** True only when both databases loaded, nothing got looser and nothing went untested. */
  passed: boolean
}
export interface FullReport extends Report { checklist: Checklist; patch: Patch }
export type Progress =
  | { stage: 'translated'; translation: Translation; checklist: Checklist }
  | { stage: 'cell'; side: 'source' | 'target'; key: string; cell: Grid[string] }
export interface Input { sql: SqlFile[]; code?: CodeFile[]; acceptOwnerPolicies?: string[] }

export async function check(files: SqlFile[], opts: { acceptOwnerPolicies?: string[]; onTranslated?: (t: Translation) => Promise<void>; onCell?: (side: 'source' | 'target', key: string, cell: Grid[string]) => void } = {}): Promise<Report> {
  const a = await loadSource(files)
  let b: World | undefined
  try {
    const translation = await translate(files, { ...opts, source: a })
    await opts.onTranslated?.(translation)
    const ids = new Set(Object.keys(translation.userIds))
    b = await loadTarget(translation.files)
    const source = await attack(a, ids, translation.callables, (k, c) => opts.onCell?.('source', k, c))
    const target = await attack(b, ids, translation.callables, (k, c) => opts.onCell?.('target', k, c))
    const verdicts = compare(source, target), all = Object.values(verdicts)
    const passed = !a.errors.length && !b.errors.length && all.length > 0 && !all.includes('looser') && !all.includes('untested')
    return { translation, source, target, verdicts, errors: { source: a.errors, target: b.errors }, passed }
  } finally { await Promise.all([a.db.close(), b?.db.close()]) }
}

/** Everything the page needs, from the text of a project. */
export async function run({ sql, code = [], acceptOwnerPolicies }: Input, tell: (p: Progress) => void = () => {}): Promise<FullReport> {
  let list!: Checklist
  const report = await check(sql, {
    acceptOwnerPolicies,
    onTranslated: async (translation) => { list = await checklist(code, sql, translation); tell({ stage: 'translated', translation, checklist: list }) },
    onCell: (side, key, cell) => tell({ stage: 'cell', side, key, cell }),
  })
  return { ...report, checklist: list, patch: patchCode(code, report.translation) }
}
