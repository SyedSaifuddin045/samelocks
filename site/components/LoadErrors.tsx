'use client'
import { useState } from 'react'
import type { LoadError } from '@samelocks/engine'
import { count } from '@/lib/words'
import { Button, SmallButton } from './Button'
import { CodeBlock } from './CodeBlock'
import { ErrorDrawing } from './ErrorPanel'
import { Card, SideSection } from './Section'

const cut = (s: string) => (s.length > 700 ? `${s.slice(0, 700)}\n…` : s)
/** SQL that did not run: the reason, the file and line, and the statement. */
export function LoadErrors({ errors, onAgain, untested = 0, translated = false, title = 'What did not load' }: { errors: LoadError[]; onAgain?: (() => void) | undefined; untested?: number; translated?: boolean; title?: string }) {
  const [all, setAll] = useState(false), shown = all ? errors : errors.slice(0, 3)
  return <SideSection title={title} intro={`${untested ? `${untested === 1 ? 'One table or function was' : `${count(untested)[0]!.toUpperCase()}${count(untested).slice(1)} tables, views or functions were`} not tested. ` : ''}${translated ? 'This is in the Amplify version we wrote, not in your app.' : 'Add what is missing to your app and check again.'}`}>
    <Card className="fix"><div className="drawing-row"><ErrorDrawing name="torn" /></div>
      {shown.map((e, i) => <div key={i} className="stack-s"><h3>{e.message}</h3><p className="soft"><code>{e.file}</code>{e.line > 0 && `, line ${e.line}`}</p>{e.statement && <CodeBlock label="The statement">{cut(e.statement)}</CodeBlock>}</div>)}
      {errors.length > shown.length && <SmallButton onClick={() => setAll(true)}>Show {errors.length - shown.length} more</SmallButton>}
      {onAgain && <div><Button onClick={onAgain}>Check again</Button></div>}</Card>
  </SideSection>
}
