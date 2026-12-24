import { attack, attackSeeded, compare, seed } from './attack.ts'
import { readFacts, today, type Today } from './exposure.ts'
import { proveFixes } from './fix.ts'
import { gained, rulesInForce, type Gained } from './gained.ts'
import { patchCode, type Patch } from './patch.ts'
import { checklist, type Checklist, type CodeFile } from './scan.ts'
import { loadSource, loadTarget, type LoadError, type World } from './simulate.ts'
import type { ProjectFix, ProjectReport } from './project.ts'
import { unsupported } from './rules.ts'
import { parseFile } from './sql.ts'
import { translate } from './translate.ts'
import type { Grid, OwnerPolicyProposal, SqlFile, Translation, Verdict } from './types.ts'

export * from './types.ts'
export { bundleFiles, zip } from './bundle.ts'
export { quickCheck, type Answer, type Ask, type AnswerItem, type Checked, type CheckKind, type CheckName, type SharedCheck, type SharedMove, type Status as AnswerStatus } from './answer.ts'
export { pick, picker, Refused, type Picked } from './pick.ts'
export { testChange, testChanges, type ChangeInput, type ChangesInput, type ChangeNote, type ChangeReport, type ChangeVerdict } from './change.ts'
export type { Exposure, Level, Today } from './exposure.ts'
export type { Gained, RuleRef } from './gained.ts'
export { checkPostgres, checkProject, understandProject, type PostgresReport, type ProjectFix, type ProjectReport } from './project.ts'
export type { PostgresFacts, PostgresOptions, Problem, SettingUse } from './postgres.ts'
export { readMove, saveMove, type Later, type SavedMove } from './moved.ts'
export { attack, checklist, compare, loadSource, loadTarget, patchCode, translate }
export type { Checklist, CodeFile, LoadError, Patch }

export interface Report {
  translation: Translation
  /** Who can get into the original app now, before any move. */
  today: Today
  source: Grid; target: Grid
  verdicts: Record<string, Verdict>
  /** For each looser permission, the rules in force on both sides. We do not claim which one caused it. */
  gained: Gained[]
  errors: { source: LoadError[]; target: LoadError[] }
  /** True only when both databases loaded, nothing got looser and nothing went untested. */
  passed: boolean
}
export interface FullReport extends Report { checklist: Checklist; patch: Patch }
export type Progress =
  | { stage: 'translated'; translation: Translation; checklist: Checklist }
  /** `proposals` now include the fix for the original project, where one was proved to work. */
  | { stage: 'today'; today: Today; proposals: OwnerPolicyProposal[] }
  | { stage: 'cell'; side: 'source' | 'target'; key: string; cell: Grid[string] }
export interface Input { sql: SqlFile[]; code?: CodeFile[]; acceptOwnerPolicies?: string[] }

/** Code that cannot run here is skipped quietly. If it also sets access rules, the picture of today is incomplete. */
const skippedRules = async (files: SqlFile[]) => (await Promise.all(files.map(parseFile))).flat().some((s) => s.kind === 'DoStmt' && !!unsupported(s) && /\b(policy|grant|revoke|row\s+level)\b/i.test(s.text))

/** Attacks the original as it is, and proves a fix for each table left open. */
async function original(a: World, files: SqlFile[], t: Translation, onCell?: (key: string, cell: Grid[string]) => void) {
  const ids = new Set(Object.keys(t.userIds)), facts = await readFacts(a, ids), seeded = await seed(a, ids)
  const grid = await attackSeeded(a, seeded, t.callables, onCell)
  const now = today(facts, grid, t.callables, !a.errors.length && !(await skippedRules(files)))
  return { grid, today: now, proposals: await proveFixes(a, seeded, grid, t.proposals) }
}

/** Who can get into a Supabase project today, without moving it. The first half of `check()`. */
export async function checkSupabase(files: SqlFile[], onCell?: (key: string, cell: Grid[string]) => void): Promise<ProjectReport> {
  const a = await loadSource(files)
  try {
    const translation = await translate(files, { source: a }), found = await original(a, files, translation, onCell)
    const fixes = found.proposals.flatMap((p): ProjectFix[] => (p.original ? [{ table: p.table, column: p.column, sql: p.original }] : []))
    return { project: { files, userIds: translation.userIds, callables: translation.callables, supabase: true }, today: found.today, grid: found.grid, fixes, errors: a.errors }
  } finally { await a.db.close() }
}

export async function check(files: SqlFile[], opts: { acceptOwnerPolicies?: string[]; onTranslated?: (t: Translation) => Promise<void>; onToday?: (t: Today, proposals: OwnerPolicyProposal[]) => void; onCell?: (side: 'source' | 'target', key: string, cell: Grid[string]) => void } = {}): Promise<Report> {
  const a = await loadSource(files)
  let b: World | undefined
  try {
    let translation = await translate(files, { ...opts, source: a })
    await opts.onTranslated?.(translation)
    const ids = new Set(Object.keys(translation.userIds))
    b = await loadTarget(translation.files)
    const rules = await rulesInForce(a)
    const { grid: source, today: now, proposals } = await original(a, files, translation, (k, c) => opts.onCell?.('source', k, c))
    translation = { ...translation, proposals }
    opts.onToday?.(now, translation.proposals)
    const target = await attack(b, ids, translation.callables, (k, c) => opts.onCell?.('target', k, c))
    const verdicts = compare(source, target), all = Object.values(verdicts)
    const passed = !a.errors.length && !b.errors.length && all.length > 0 && !all.includes('looser') && !all.includes('untested')
    const more = await gained(verdicts, { files, rules }, { files: translation.files, rules: await rulesInForce(b) })
    return { translation, today: now, source, target, verdicts, gained: more, errors: { source: a.errors, target: b.errors }, passed }
  } finally { await Promise.all([a.db.close(), b?.db.close()]) }
}

/** Everything the page needs, from the text of a project. */
export async function run({ sql, code = [], acceptOwnerPolicies }: Input, tell: (p: Progress) => void = () => {}): Promise<FullReport> {
  let list!: Checklist
  const report = await check(sql, {
    acceptOwnerPolicies,
    onTranslated: async (translation) => { list = await checklist(code, sql, translation); tell({ stage: 'translated', translation, checklist: list }) },
    onToday: (t, proposals) => tell({ stage: 'today', today: t, proposals }),
    onCell: (side, key, cell) => tell({ stage: 'cell', side, key, cell }),
  })
  return { ...report, checklist: list, patch: patchCode(code, report.translation) }
}
