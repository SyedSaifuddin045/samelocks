'use client'
import { Component, type ReactNode } from 'react'
import { Button } from './Button'
import { ErrorPanel } from './ErrorPanel'

export const isOld = (e: unknown) => e instanceof Error && /ChunkLoadError|Loading chunk|Failed to load chunk|dynamically imported module|Importing a module script failed/i.test(`${e.name} ${e.message}`)
const KEY = 'samelocks-reloaded'
/** A page from an older version asks for files that are gone. Loads the page again, but only once in five minutes. */
export function reloadOnce(e: unknown): boolean {
  if (!isOld(e)) return false
  try {
    if (Date.now() - Number(sessionStorage.getItem(KEY) ?? 0) < 300_000) return false
    sessionStorage.setItem(KEY, String(Date.now()))
  } catch { return false }
  location.reload()
  return true
}
export const Broken = ({ onAgain, old }: { onAgain: () => void; old: boolean }) => old
  ? <ErrorPanel trouble={{ what: 'This page is from an older version of the site.', fix: 'Reload it to carry on. Your check starts again by itself.', drawing: 'torn' }}><Button onClick={() => location.reload()}>Reload</Button></ErrorPanel>
  : <ErrorPanel trouble={{ what: 'This part of the page broke.', fix: 'The rest still works. Nothing here counts as a pass.', drawing: 'broken' }}><Button onClick={onAgain}>Try again</Button></ErrorPanel>

/** Goes around each section, so one fault does not take the page down. */
export class Boundary extends Component<{ children: ReactNode; wrap?: boolean }, { error: unknown }> {
  state = { error: null as unknown }
  static getDerivedStateFromError = (error: unknown) => ({ error: error ?? new Error('unknown') })
  componentDidCatch(e: unknown) { reloadOnce(e) }
  render() {
    if (!this.state.error) return this.props.children
    const panel = <Broken old={isOld(this.state.error)} onAgain={() => this.setState({ error: null })} />
    return this.props.wrap === false ? panel : <section className="sec wrap">{panel}</section>
  }
}
