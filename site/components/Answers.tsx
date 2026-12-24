import type { Half } from '@/lib/words'
import { Lock } from './Lock'

export interface AnswerRow { status: string; lock: Half; means: string; does: string; pass?: boolean }
/** Every answer an agent can get, and what it should do next. */
export const Answers = ({ rows }: { rows: AnswerRow[] }) => <div className="sheet answers">
  <div className="answer head" aria-hidden="true"><span /><span>Answer</span><span>What it means</span><span>What the agent does</span></div>
  <ul>{rows.map((r) => <li key={r.status} className={`answer ${r.pass ? 'pass' : ''}`}><Lock size="big" before={r.lock} /><h3><code>{r.status}</code></h3><p>{r.means}</p><p className="does"><span className="sr">The agent: </span>{r.does}</p></li>)}</ul>
</div>
