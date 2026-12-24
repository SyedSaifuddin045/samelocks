import type { SavedReceipt } from '@samelocks/server'
import { Notice } from '@/components/Section'

/** Says who ran the check. Only our own server can say it was us. */
export function RanBy({ receipt: { ranBy, source } }: { receipt: Pick<SavedReceipt, 'ranBy' | 'source'> }) {
  const again = source.kind === 'sample' ? ' It takes a few seconds.' : source.kind === 'repo' ? ' The app may have changed since.' : ''
  return <section className="wrap sec near">{ranBy === 'server'
    ? <Notice strong><h2>Our server ran this check</h2><p>It tested {source.kind === 'local' ? 'the files that were sent to it. We cannot tell whether those are the whole project' : 'the public repo as it was then. It may have changed since'}.</p></Notice>
    : <Notice strong><h2>{source.kind === 'local' ? 'This is what the visitor’s computer reported' : 'This is what the visitor’s browser reported'}</h2><p>SameLocks did not verify it on a server. {source.kind === 'local' ? 'Only someone with the project can run it again.' : `Run the check yourself to be sure.${again}`}</p></Notice>}</section>
}
