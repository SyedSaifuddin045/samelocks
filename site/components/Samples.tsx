import { ABOUT } from '@/lib/samples'
import { SAMPLES, TITLE, checkUrl } from '@/lib/source'
import { SampleLink } from './SampleLink'
import { Card } from './Section'

/** The three bundled apps. They need no repo, so they are offered beside every error. */
export const Samples = () => <Card><ul>{SAMPLES.map((name, i) => <li className="sample" key={name}><h3>{TITLE[name]}</h3><p>{ABOUT[name].does}<br /><span className="soft">{ABOUT[name].result}</span></p><div><SampleLink turn line={i > 0} href={checkUrl({ source: { kind: 'sample', name } })}>Check {TITLE[name]}</SampleLink></div></li>)}</ul></Card>
