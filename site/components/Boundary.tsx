'use client'
import { Component, type ReactNode } from 'react'
import { isOld, reloadOnce } from '@/lib/reload'
import { Button } from './Button'
import { ErrorPanel } from './ErrorPanel'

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
