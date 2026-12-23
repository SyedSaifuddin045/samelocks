import type { ReactNode } from 'react'
import { CopyCode } from './CodeBlock'
import { Name } from './Rich'
import { Card } from './Section'

/** A rule that closes an open table. It is shown only after it was tried on a copy. */
export function FixCard({ table, sql, children }: { table: string; sql: string; children?: ReactNode }) {
  return <Card className="fix"><h3>Give <Name>{table}</Name> back to its owners</h3><p>We tried this on a copy of your app. Strangers and other users were kept out, and owners could still do all four.</p><CopyCode label="The fix">{sql}</CopyCode>{children}</Card>
}
