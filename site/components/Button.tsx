import Link from 'next/link'
import type { ButtonHTMLAttributes, ComponentProps, ReactNode, Ref } from 'react'
import { Spinner } from './Spinner'

interface Look { line?: boolean; /** The size used in the header and beside other controls. */ small?: boolean; /** A small key that turns when someone points at the button. For the buttons that start a check. */ turn?: boolean; children: ReactNode }
const TurnKey = () => <svg className="turn" viewBox="0 0 26 14" aria-hidden="true"><path fill="currentColor" fillRule="evenodd" d="M7 0a7 7 0 1 0 6.3 10H16l1.5-2 1.5 2 1.5-2 1.5 2h1.6L26 7l-2.4-3H13.3A7 7 0 0 0 7 0ZM4.6 5a2 2 0 1 1 0 4 2 2 0 0 1 0-4Z" /></svg>
const look = (line?: boolean, small?: boolean) => `btn${line ? ' line' : ''}${small ? ' small' : ''}`
/** While busy it keeps its place and focus, and ignores presses. */
export function Button({ line, small, turn, busy, children, onClick, ref, className = '', ...rest }: Look & { busy?: boolean; ref?: Ref<HTMLButtonElement> } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" ref={ref} className={`${look(line, small)} ${className}`} {...(busy && { 'aria-disabled': true })} onClick={busy ? (e) => e.preventDefault() : onClick} {...rest}>{busy ? <Spinner /> : turn && <TurnKey />}{children}</button>
}
export function LinkButton({ line, small, turn, children, href, className = '', ...rest }: Look & ComponentProps<typeof Link>) {
  return typeof href === 'string' && /^(https?:|mailto:|#)/.test(href)
    ? <a className={`${look(line, small)} ${className}`} href={href} {...(/^http/.test(href) && { target: '_blank', rel: 'noreferrer' })}>{children}</a>
    : <Link className={`${look(line, small)} ${className}`} href={href} {...rest}>{turn && <TurnKey />}{children}</Link>
}
/** A plain link to somewhere outside the site. */
export const OutLink = ({ href, children }: { href: string; children: ReactNode }) => <a href={href} {...(/^http/.test(href) && { target: '_blank', rel: 'noreferrer' })}>{children}</a>
/** The links at the top of every page. */
export const NavLink = (props: ComponentProps<typeof LinkButton>) => <LinkButton line small {...props} />
/** For the small things beside a main button: show, hide, cancel, close. */
export const SmallButton = (props: ComponentProps<typeof Button>) => <Button line small {...props} />
export const Actions = ({ children }: { children: ReactNode }) => <div className="acts">{children}</div>
