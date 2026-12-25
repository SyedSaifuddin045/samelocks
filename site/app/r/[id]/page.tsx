import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { cache } from 'react'
import type { SavedReceipt } from '@samelocks/server'
import { NavLink } from '@/components/Button'
import { Shell } from '@/components/Shell'
import { pageMeta } from '@/lib/meta'
import { fromCells } from '@/lib/model'
import { SAMPLES } from '@/lib/source'
import { database } from '@/lib/server'
import { headline } from '@/lib/verdict'
import { AgentResult } from './AgentResult'
import { SharedResult } from './SharedResult'
import { nameOf } from './source'
import { Unread } from './Unread'

type Found = { saved: SavedReceipt } | { problem: 'none' | 'unavailable' | 'failed' }
export const dynamic = 'force-dynamic'
/** Read once for each request, for the page and for its title. */
const read = cache(async (id: string): Promise<Found> => {
  if (!/^[\w-]{12}$/.test(id)) return { problem: 'none' }
  const rpc = database()
  if (!rpc) return { problem: 'unavailable' }
  try {
    const saved = (await rpc('read_receipt', { _id: id })) as SavedReceipt | null
    return saved && (saved.source.kind !== 'sample' || (SAMPLES as readonly string[]).includes(saved.source.name)) ? { saved } : { problem: 'none' }
  } catch (e) { console.error(e); return { problem: 'failed' } }
})
const SHORT = { problems: 'someone can get in', failed: 'the SQL did not run', incomplete: 'not a pass yet', review: 'something to look at', clear: 'everything tested, nothing found' }
interface Props { params: Promise<{ id: string }> }
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const found = await read((await params).id), robots = { index: false }
  if (!('saved' in found)) return { title: 'Shared result', robots }
  const { saved } = found, title = `${nameOf(saved.source)}: ${'version' in saved ? SHORT[saved.status] : headline(fromCells(saved.cells), saved.passed)}`, description = saved.ranBy === 'server' ? 'A check that ran on the SameLocks server.' : `What a visitor’s ${saved.source.kind === 'local' ? 'computer' : 'browser'} reported.${saved.source.kind === 'local' ? '' : ' You can run the same check yourself.'}`
  return { ...pageMeta(title, description), robots }
}
function Saved({ saved }: { saved: SavedReceipt }) {
  const day = new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(saved.created_at))
  return 'version' in saved ? <AgentResult receipt={saved} day={day} /> : <SharedResult receipt={saved} day={day} />
}
export default async function Page({ params }: Props) {
  const found = await read((await params).id)
  if ('problem' in found && found.problem === 'none') notFound()
  return <Shell here="Shared result" nav={<NavLink href="/#own">Check an app</NavLink>}>{'saved' in found ? <Saved saved={found.saved} /> : <Unread off={found.problem === 'unavailable'} />}</Shell>
}
