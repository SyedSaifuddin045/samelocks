import { Fragment } from 'react'

/** A name from the app, which may break after an underscore. */
export const Name = ({ children }: { children: string }) => <code>{children.split('_').map((part, i, all) => <Fragment key={i}>{part}{i < all.length - 1 && <>_<wbr /></>}</Fragment>)}</code>
/** Plain text in which names stand between backticks. Nothing in it is ever read as HTML. */
export const Rich = ({ text }: { text: string }) => text.split('`').map((part, i) => (i % 2 ? <Name key={i}>{part}</Name> : <Fragment key={i}>{part}</Fragment>))
