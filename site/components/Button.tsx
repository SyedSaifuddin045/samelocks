import Link from 'next/link'
import type { ButtonHTMLAttributes, ComponentProps, ReactNode, Ref } from 'react'
import { Spinner } from './Spinner'

interface Look { line?: boolean; children: ReactNode }
/** While busy it keeps its place and focus, and ignores presses. */
export function Button({ line, busy, children, onClick, ref, className = '', ...rest }: Look & { busy?: boolean; ref?: Ref<HTMLButtonElement> } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" ref={ref} className={`btn ${line ? 'line' : ''} ${className}`} {...(busy && { 'aria-disabled': true })} onClick={busy ? (e) => e.preventDefault() : onClick} {...rest}>{busy && <Spinner />}{children}</button>
}
export function LinkButton({ line, children, href, ...rest }: Look & Omit<ComponentProps<typeof Link>, 'className'>) {
  return typeof href === 'string' && /^(https?:|#)/.test(href)
    ? <a className={`btn ${line ? 'line' : ''}`} href={href} {...(href[0] !== '#' && { target: '_blank', rel: 'noreferrer' })}>{children}</a>
    : <Link className={`btn ${line ? 'line' : ''}`} href={href} {...rest}>{children}</Link>
}
export const TextButton = ({ className = '', ...rest }: ButtonHTMLAttributes<HTMLButtonElement>) => <button type="button" className={`text-btn ${className}`} {...rest} />
export const Actions = ({ children }: { children: ReactNode }) => <div className="acts">{children}</div>
