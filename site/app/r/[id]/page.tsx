import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { cache } from 'react'
import type { Receipt } from '@samelocks/server'
import { Shell } from '@/components/Shell'
import { fromCells } from '@/lib/model'
import { SAMPLES, titleOf } from '@/lib/source'
import { database } from '@/lib/server'
import { headline } from '@/lib/verdict'
import { SharedResult } from './SharedResult'
import { sourceOf } from './source'
import { Unread } from './Unread'

type Saved = Receipt & { created_at: string }
type Found = { saved: Saved } | { problem: 'none' | 'unavailable' | 'failed' }
export const dynamic = 'force-dynamic'
/** Read once for each request, for the page and for its title. */
const read = cache(async (id: string): Promise<Found> => {
  if (!/^[\w-]{12}$/.test(id)) return { problem: 'none' }
  const rpc = database()
  if (!rpc) return { problem: 'unavailable' }
  try {
    const saved = (await rpc('read_receipt', { _id: id })) as Saved | null
    return saved && (saved.source.kind === 'repo' || (SAMPLES as readonly string[]).includes(saved.source.name)) ? { saved } : { problem: 'none' }
  } catch (e) { console.error(e); return { problem: 'failed' } }
})
interface Props { params: Promise<{ id: string }> }
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const found = await read((await params).id), robots = { index: false }
  if (!('saved' in found)) return { title: 'Shared result', robots }
  const { saved } = found, title = `${titleOf(sourceOf(saved.source))}: ${headline(fromCells(saved.cells), saved.passed)}`, description = 'What a visitor’s browser reported. You can run the same check yourself.'
  return { title, description, robots, openGraph: { title, description } }
}
export default async function Page({ params }: Props) {
  const found = await read((await params).id)
  if ('problem' in found && found.problem === 'none') notFound()
  return <Shell here="Shared result" nav={<Link href="/#own">Check your own app</Link>}>{'saved' in found ? <SharedResult receipt={found.saved} day={new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(found.saved.created_at))} /> : <Unread off={found.problem === 'unavailable'} />}</Shell>
}
