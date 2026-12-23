import { attack, compare } from './attack.ts'
import { loadSource, loadTarget, type LoadError } from './simulate.ts'
import { translate } from './translate.ts'
import type { Grid, SqlFile, Translation, Verdict } from './types.ts'

export * from './types.ts'
export { attack, compare, loadSource, loadTarget, translate }

export interface Report {
  translation: Translation
  source: Grid; target: Grid
  verdicts: Record<string, Verdict>
  errors: { source: LoadError[]; target: LoadError[] }
  /** True only when both databases loaded, nothing got looser and nothing went untested. */
  passed: boolean
}

export async function check(files: SqlFile[], opts: { acceptOwnerPolicies?: string[] } = {}): Promise<Report> {
  const translation = await translate(files, opts)
  const ids = new Set(Object.keys(translation.userIds))
  const [a, b] = await Promise.all([loadSource(files), loadTarget(translation.files)])
  try {
    const source = await attack(a, ids), target = await attack(b, ids), verdicts = compare(source, target)
    const all = Object.values(verdicts)
    const passed = !a.errors.length && !b.errors.length && all.length > 0 && !all.includes('looser') && !all.includes('untested')
    return { translation, source, target, verdicts, errors: { source: a.errors, target: b.errors }, passed }
  } finally { await Promise.all([a.db.close(), b.db.close()]) }
}
