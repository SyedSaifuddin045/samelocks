import type { ReactNode } from 'react'

/** One line of text that changes in place. Every version keeps its room, so nothing below it moves. */
export function Swap({ children, others, at, room = [] }: { children: ReactNode; others: Record<string, string>; at: string | null; /** More text that can take this place later. */ room?: ReactNode[] }) {
  const on = at !== null && at in others ? at : null
  return <div className="swap"><p className={on === null ? 'on' : ''} aria-live="polite">{children}</p>{Object.entries(others).map(([k, says]) => <p key={k} className={on === k ? 'on' : ''} aria-hidden="true">{says}</p>)}{room.map((says, i) => <p key={`room ${i}`} aria-hidden="true">{says}</p>)}</div>
}
