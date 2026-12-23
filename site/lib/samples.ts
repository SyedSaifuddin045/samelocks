import type { SqlFile } from '@samelocks/engine/types'
import type { SampleName } from './source.ts'

export interface Sample { sql: SqlFile[]; code: { path: string; text: string }[] }
/** Bundled with the site, so a sample needs no network of its own. */
export async function loadSample(name: SampleName): Promise<Sample> {
  switch (name) {
    case 'crewboard': return (await import('../data/samples/crewboard.json')).default
    case 'team-roles': return (await import('../data/samples/team-roles.json')).default
    case 'chat': return (await import('../data/samples/chat.json')).default
  }
}
/** The counts are checked against the engine by a test. */
export const ABOUT: Record<SampleName, { does: string; result: string; about: string }> = {
  crewboard: { does: 'Job tracking for a small contractor', result: '63 permissions. One table was open to everyone.', about: 'We left it open on purpose, to show what the check finds.' },
  'team-roles': { does: 'Shared projects with an admin', result: '83 permissions, all the same.', about: '' },
  chat: { does: 'Rooms, files and live updates', result: '36 permissions, all the same. 10 features need you.', about: '' },
}
