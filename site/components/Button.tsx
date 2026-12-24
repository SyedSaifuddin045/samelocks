import Link from 'next/link'
import type { ButtonHTMLAttributes, ComponentProps, ReactNode, Ref } from 'react'
import { Spinner } from './Spinner'

interface Look { line?: boolean; /** A small key that turns when someone points at the button. For the buttons that start a check. */ turn?: boolean; children: ReactNode }
const TurnKey = () => <svg className="turn" viewBox="0 0 26 14" aria-hidden="true"><path fill="currentColor" fillRule="evenodd" d="M7 0a7 7 0 1 0 6.3 10H16l1.5-2 1.5 2 1.5-2 1.5 2h1.6L26 7l-2.4-3H13.3A7 7 0 0 0 7 0ZM4.6 5a2 2 0 1 1 0 4 2 2 0 0 1 0-4Z" /></svg>
/** While busy it keeps its place and focus, and ignores presses. */
export function Button({ line, turn, busy, children, onClick, ref, className = '', ...rest }: Look & { busy?: boolean; ref?: Ref<HTMLButtonElement> } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" ref={ref} className={`btn ${line ? 'line' : ''} ${className}`} {...(busy && { 'aria-disabled': true })} onClick={busy ? (e) => e.preventDefault() : onClick} {...rest}>{busy ? <Spinner /> : turn && <TurnKey />}{children}</button>
}
export function LinkButton({ line, turn, children, href, ...rest }: Look & Omit<ComponentProps<typeof Link>, 'className'>) {
  return typeof href === 'string' && /^(https?:|mailto:|#)/.test(href)
    ? <a className={`btn ${line ? 'line' : ''}`} href={href} {...(/^http/.test(href) && { target: '_blank', rel: 'noreferrer' })}>{children}</a>
    : <Link className={`btn ${line ? 'line' : ''}`} href={href} {...rest}>{turn && <TurnKey />}{children}</Link>
}
/** A plain link to somewhere outside the site. */
export const OutLink = ({ href, children }: { href: string; children: ReactNode }) => <a href={href} {...(/^http/.test(href) && { target: '_blank', rel: 'noreferrer' })}>{children}</a>
export const TextButton = ({ className = '', ...rest }: ButtonHTMLAttributes<HTMLButtonElement>) => <button type="button" className={`text-btn ${className}`} {...rest} />
export const Actions = ({ children }: { children: ReactNode }) => <div className="acts">{children}</div>
