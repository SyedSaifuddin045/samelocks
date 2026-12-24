import type { CSSProperties, Ref } from 'react'
import type { Person } from '@samelocks/engine/types'
import { Lock } from '@/components/Lock'
import { Name } from '@/components/Rich'
import type { Now, Phase } from '@/lib/playback'
import type { Run } from '@/lib/session'
import { DOES, ONE, VERB, WHO, cap, some } from '@/lib/words'

const STEPS: [Phase, string][] = [['reading', 'Read your app'], ['translated', 'Make two copies'], ['original', 'Try the original'], ['amplify', 'Try the Amplify copy'], ['done', 'Compare']]
/** Where the check is now. The order is the real order of the work, and each line fills as its step goes on. */
export function Steps({ phase, ref }: { phase: Phase; ref: Ref<HTMLOListElement> }) {
  const at = STEPS.findIndex(([p]) => p === phase)
  return <ol className="steps" ref={ref}>{STEPS.map(([p, says], i) => <li key={p} className={i < at || phase === 'done' ? 'past' : i === at ? 'now' : ''} {...(i === at && { 'aria-current': 'step' as const })}><span className="step-fill" aria-hidden="true" style={{ '--fill': `var(--at-${p}, 0)` } as CSSProperties} />{says}</li>)}</ol>
}

const WANT: Partial<Record<Person, string>> = { stranger: 'Has not signed in', other: 'Signed in, but these rows are someone else’s', owner: 'Signed in, and these are their own rows', admin: 'Has the powerful role' }
/** One try at a time: who, what, and what the database did. Everything shown has really happened. */
function Trying({ now, side }: { now: Now; side: 'original' | 'amplify' }) {
  const got = now.result === 'allow', un = now.result === 'untested'
  return <div className="trying">
    <div className="try-says"><p className="try-who"><strong>{WHO[now.person]}</strong> <span>{WANT[now.person]}</span></p>
      <p className="try-what">{cap(ONE[now.person])} tries to {DOES[now.act]} <Name>{now.thing}</Name></p>
      <p className={`try-got ${got ? 'in' : ''}`}><Lock size="big" before={now.result} />{un ? 'Could not be tested' : got ? 'Got in' : 'Kept out'}{side === 'amplify' && now.was !== now.result && now.was === 'allow' && <span>They got in on the original</span>}{side === 'amplify' && now.was === 'deny' && got && <span>They were kept out of the original</span>}</p></div>
    <table className="try-grid"><caption><Name>{now.thing}</Name>{side === 'original' ? ', on the original' : ', on the Amplify copy'}</caption><thead><tr><td />{now.acts.map((a) => <th key={a} scope="col">{VERB[a]}</th>)}</tr></thead>
      <tbody>{now.people.map((p) => <tr key={p}><th scope="row">{WHO[p]}</th>{now.acts.map((a) => <td key={a} className={p === now.person && a === now.act ? 'at' : ''}><Lock size="mid" before={now.done[`${a} ${p}`] ?? 'pending'} fresh={p === now.person && a === now.act} /></td>)}</tr>)}</tbody></table>
  </div>
}

/** What this step does, in one picture. */
export function Stage({ run, phase, now }: { run: Run; phase: Phase; now: Now | null }) {
  const tables = (run.checklist?.rows ?? []).filter((r) => r.feature === 'database' && r.what.startsWith('table ')).map((r) => r.what.slice(6)), names = [...new Set(tables)]
  if ((phase === 'original' || phase === 'amplify') && now) return <Trying key={phase} now={now} side={phase} />
  if (phase === 'reading') return <div className="found"><p>{names.length ? `Your app keeps its data in ${some(names.length, 'table')}. We check the locks on each one.` : 'We look for the tables your app keeps, and the locks on each one.'}</p><ul>{names.slice(0, 12).map((n, i) => <li key={n} style={{ animationDelay: `${i * 160}ms` }}><Name>{n}</Name></li>)}{names.length > 12 && <li>{names.length - 12} more</li>}</ul></div>
  if (phase === 'translated' || phase === 'original' || phase === 'amplify') return <div className="copies"><div><h2>The original</h2><p>Your app’s tables and locks, exactly as they are now.</p></div><div><h2>The Amplify copy</h2><p>The same app, rewritten for Amplify. {some(run.checklist?.counts.changed ?? 0, 'feature')} had to change.</p></div><p className="copies-note">Both copies live in this browser tab, with made-up rows. Your real app is not touched.</p></div>
  return null
}
