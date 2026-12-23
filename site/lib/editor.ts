import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
import { PostgreSQL, sql } from '@codemirror/lang-sql'
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { EditorState } from '@codemirror/state'
import { EditorView, keymap } from '@codemirror/view'
import { tags } from '@lezer/highlight'

/** CodeMirror, loaded only when someone is about to type SQL. Tab leaves the box, so nobody using a keyboard gets stuck. */
export function openEditor(parent: HTMLElement, { label, hint, value, onChange, focusAt }: { label: string; hint: string; value: string; onChange: (v: string) => void; focusAt?: number }) {
  const view = new EditorView({
    parent,
    state: EditorState.create({ doc: value, extensions: [
      history(), keymap.of([...defaultKeymap, ...historyKeymap]), sql({ dialect: PostgreSQL }), EditorView.lineWrapping,
      syntaxHighlighting(HighlightStyle.define([{ tag: [tags.keyword, tags.bool, tags.null], class: 'cm-keyword' }, { tag: [tags.string, tags.special(tags.string)], class: 'cm-string' }, { tag: tags.comment, class: 'cm-comment' }])),
      EditorView.contentAttributes.of({ 'aria-labelledby': label, 'aria-describedby': hint, spellcheck: 'false', autocapitalize: 'none' }),
      EditorView.updateListener.of((u) => { if (u.docChanged) onChange(u.state.doc.toString()) }),
    ] }),
  })
  if (focusAt !== undefined) { view.focus(); view.dispatch({ selection: { anchor: Math.min(focusAt, view.state.doc.length) } }) }
  return { set: (v: string) => { if (v !== view.state.doc.toString()) view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: v } }) }, destroy: () => view.destroy() }
}
