'use client'
import { useRef, useState } from 'react'
import type { Receipt } from '@samelocks/server'
import { saveReceipt, type Saved } from '@/lib/share'
import { Actions, Button } from './Button'
import { CopyKeys, useCopy } from './CodeBlock'
import { Dialog } from './Dialog'
import { ErrorPanel } from './ErrorPanel'
import { Field } from './Field'

function Link({ url }: { url: string }) {
  const input = useRef<HTMLInputElement>(null), { state, copy } = useCopy(url, () => input.current)
  return <><Field ref={input} label="Link" readOnly value={url} onFocus={(e) => e.target.select()} action={<Button onClick={copy}>{state === 'copied' ? 'Copied' : 'Copy'}</Button>} />{state === 'refused' && <CopyKeys />}<p className="soft">It shows the app’s name, its table names and what each lock did, not your SQL or code.</p></>
}
/** Says what will be saved, saves it once, and gives the link. */
export function ShareDialog({ open, onClose, receipt }: { open: boolean; onClose: () => void; receipt: () => Receipt }) {
  const [saved, setSaved] = useState<Saved | null>(null), [busy, setBusy] = useState(false)
  const save = async () => { setBusy(true); setSaved(await saveReceipt(receipt())); setBusy(false) }
  const done = saved && 'id' in saved ? `${location.origin}/r/${saved.id}` : null, wrong = saved && 'problem' in saved ? saved : null
  return <Dialog open={open} onClose={onClose} title={done ? 'Your link is ready' : 'Share this result'}>
    {done ? <Link url={done} /> : wrong ? <>
      <ErrorPanel look="inline" trouble={{ what: wrong.says, fix: wrong.problem === 'full' ? 'You can still download the zip. ACCESS-CHECK.md holds the same results.' : 'Your check still counts, and you can still download the zip.', drawing: wrong.problem === 'full' ? 'waiting' : 'broken' }} />
      <Actions>{wrong.problem === 'full' ? <Button onClick={onClose}>Back to the result</Button> : <><Button busy={busy} onClick={save}>Try again</Button><Button line onClick={onClose}>Close</Button></>}</Actions>
    </> : <>
      <p>This saves the app’s name, its table names and what each lock did. It does not save your SQL or code.</p><p className="soft">Anyone with the link can see it.</p>
      <Actions><Button busy={busy} onClick={save}>{busy ? 'Saving' : 'Save and get a link'}</Button></Actions>
    </>}
  </Dialog>
}
