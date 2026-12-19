// A Python editor (CodeMirror 6). Each file keeps its own undo history while the page is open.
import { useEffect, useRef } from 'react'
import { python } from '@codemirror/lang-python'
import { EditorState, StateEffect, StateField } from '@codemirror/state'
import type { Extension } from '@codemirror/state'
import { Decoration, EditorView, keymap } from '@codemirror/view'
import { indentWithTab } from '@codemirror/commands'
import { basicSetup } from 'codemirror'

const setBad = StateEffect.define<number | null>()
/** The line an error points at, tinted until the text changes. */
const badLine = StateField.define({
  create: () => Decoration.none,
  update(deco, tr) {
    if (tr.docChanged) return Decoration.none
    for (const e of tr.effects)
      if (e.is(setBad))
        deco =
          e.value && e.value <= tr.state.doc.lines
            ? Decoration.set([
                Decoration.line({ class: 'cm-bad-line' }).range(tr.state.doc.line(e.value).from),
              ])
            : Decoration.none
    return deco
  },
  provide: (f) => EditorView.decorations.from(f),
})

const theme = EditorView.theme({
  '&': { height: '100%', fontSize: '12.5px', backgroundColor: 'var(--background)' },
  '.cm-scroller': { fontFamily: 'var(--ds-font-mono)', lineHeight: '20px' },
  '.cm-gutters': { backgroundColor: 'var(--background)', color: 'var(--muted-foreground)', border: 'none' },
  '.cm-activeLine, .cm-activeLineGutter': {
    backgroundColor: 'color-mix(in oklab, var(--foreground) 4%, transparent)',
  },
  '.cm-content': { caretColor: 'var(--foreground)' },
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground': {
    backgroundColor: 'color-mix(in oklab, var(--accent) 30%, transparent) !important',
  },
  '.cm-bad-line': {
    backgroundColor: 'color-mix(in oklab, var(--down) 18%, transparent)',
    boxShadow: 'inset 2px 0 0 var(--down)',
  },
})

export default function CodeEditor({
  file,
  value,
  onChange,
  onRun,
  badLineAt,
}: {
  /** which document this is: a new file name starts its own state (and undo history) */
  file: string
  value: string
  onChange: (v: string) => void
  /** ⌘/Ctrl + Enter */
  onRun: () => void
  badLineAt?: number | null
}) {
  const host = useRef<HTMLDivElement>(null)
  const view = useRef<EditorView | null>(null)
  const states = useRef(new Map<string, EditorState>())
  const cb = useRef({ onChange, onRun })
  cb.current = { onChange, onRun }

  const make = (doc: string) => {
    const ext: Extension[] = [
      basicSetup,
      python(),
      theme,
      badLine,
      keymap.of([{ key: 'Mod-Enter', run: () => (cb.current.onRun(), true) }, indentWithTab]),
      EditorView.updateListener.of((u) => u.docChanged && cb.current.onChange(u.state.doc.toString())),
    ]
    return EditorState.create({ doc, extensions: ext })
  }

  useEffect(() => {
    const v = new EditorView({ parent: host.current! })
    view.current = v
    return () => v.destroy()
  }, [])

  // switching files: park the old state, bring back (or start) this one's
  const shown = useRef<string | null>(null)
  useEffect(() => {
    const v = view.current!
    if (shown.current === file) return
    if (shown.current) states.current.set(shown.current, v.state)
    const kept = states.current.get(file)
    v.setState(kept && kept.doc.toString() === value ? kept : make(value))
    shown.current = file
  }, [file, value])

  // the text replaced from outside (a script loaded or copied): take it, dropping undo
  useEffect(() => {
    const v = view.current!
    if (shown.current === file && v.state.doc.toString() !== value) v.setState(make(value))
  }, [value, file])

  useEffect(() => {
    const v = view.current!
    v.dispatch({ effects: setBad.of(badLineAt ?? null) })
    if (badLineAt && badLineAt <= v.state.doc.lines) {
      const at = v.state.doc.line(badLineAt).from
      v.dispatch({ selection: { anchor: at }, effects: EditorView.scrollIntoView(at, { y: 'center' }) })
      v.focus()
    }
  }, [badLineAt, file])

  return <div ref={host} className="h-full min-h-0 overflow-hidden" />
}
