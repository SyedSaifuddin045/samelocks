import type { ReactNode } from 'react'

export const Spinner = () => <span className="spin" aria-hidden="true" />
/** Says what is going on now. */
export const Busy = ({ children, live = true }: { children: ReactNode; live?: boolean }) => <p className="busy" {...(live && { role: 'status' })}><Spinner /><span>{children}</span></p>
