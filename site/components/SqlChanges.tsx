'use client'
import { useState } from 'react'
import type { FileChange, Side } from '@/lib/diff'
import { SmallButton } from './Button'
import { CodeBlock } from './CodeBlock'
import { Rich } from './Rich'
import { Card } from './Section'
import { Tabs } from './Tabs'

const LINES = 24
function Cut({ side, label }: { side: Side; label: string }) {
  const [all, setAll] = useState(false), lines = side.text.split('\n'), long = lines.length > LINES + 6 && !all, text = long ? lines.slice(0, LINES).join('\n') : side.text
  return <div><h3>{label}</h3><CodeBlock label={`${label} SQL`} marks={side.marks.filter(([, to]) => to <= text.length)}>{text}</CodeBlock>{long && <SmallButton onClick={() => setAll(true)}>Show {lines.length - LINES} more lines</SmallButton>}</div>
}
/** The two versions side by side, for one reason. */
export const Pair = ({ before, after }: { before: Side; after: Side }) => <div className="pairs"><Cut side={before} label="Original" /><Cut side={after} label="Amplify" /></div>

/** Every edit to the SQL, file by file, with its reason. */
export function SqlChanges({ files, at, onFile }: { files: FileChange[]; at: string; onFile: (label: string) => void }) {
  const file = files.find((f) => f.label === at) ?? files[0]
  if (!file) return null
  return <Tabs look="pick" label="File" value={file.label} onChange={onFile} items={files.map((f) => ({ value: f.label, label: f.label }))}>
    <Card>{file.hunks.length ? file.hunks.map((h, i) => <div className="hunk" key={`${file.label}${i}`}><p><Rich text={h.why} /></p><Pair before={h.before} after={h.after} /></div>) : <p>Nothing had to change in this file.</p>}</Card>
  </Tabs>
}
