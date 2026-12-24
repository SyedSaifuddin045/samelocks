import { ABOUT } from '@/lib/samples'
import { SAMPLES, TITLE, checkUrl } from '@/lib/source'
import { LinkButton } from './Button'
import { Card } from './Section'

/** The three bundled apps. They need no network, so they are offered beside every error. */
export const Samples = () => <Card><ul>{SAMPLES.map((name, i) => <li className="sample" key={name}><h3>{TITLE[name]}</h3><p>{ABOUT[name].does}<br /><span className="soft">{ABOUT[name].result}</span></p><LinkButton turn line={i > 0} href={checkUrl({ source: { kind: 'sample', name } })}>Check {TITLE[name]}</LinkButton></li>)}</ul></Card>
