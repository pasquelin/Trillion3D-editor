import type { editor, IDisposable } from 'monaco-editor'
import { useEffect, useRef, useState, type RefObject } from 'react'
import { failedSaveLine } from '@/features/shell/Document/closeTab'
import { markDocumentModified } from '@/features/shell/documents'
import { compileScript } from '@/runtime/compile'
import { writeLog } from '@/stores/editor'
import { fileRevision, projectFs, useProjectStore } from '@/stores/project'
import { readText } from '@/vfs/types'
import { onReveal, takeReveal } from './codeReveal'
import {
  holdModel,
  isDirty,
  releaseModel,
  replaceText,
  saveCodeFile,
  type HeldModel,
} from './codeModels'
import { publishProblems } from './codeProblems'
import { messageOf } from '@shared/guards'
import { STUDIO_THEME, type Monaco } from './monacoSetup'
import { isScriptPath } from '@/model/project'

/**
 * Where the tab stands: `missing` is the FILE gone, `failed` the editor itself not loading —
 * two different answers, each said in its own words.
 */
export type CodePhase = 'loading' | 'ready' | 'missing' | 'failed'

type Open = { editor: editor.IStandaloneCodeEditor; held: HeldModel; refreshDirty(): void }

const COMPILE_DELAY = 300
const MARKER_OWNER = 'trillion3d'

/** The play mode's compiler over the text, as markers: what Play would refuse, before Play. */
function markCompileErrors(monaco: Monaco, path: string, model: editor.ITextModel): void {
  const result = isScriptPath(path) ? compileScript(model.getValue(), path) : null
  const errors = result && !result.ok ? result.errors : []
  monaco.editor.setModelMarkers(
    model,
    MARKER_OWNER,
    errors.map(error => {
      const line = Math.min(Math.max(1, error.line), model.getLineCount())
      return {
        severity: monaco.MarkerSeverity.Error,
        message: error.message,
        startLineNumber: line,
        startColumn: error.column,
        endLineNumber: line,
        endColumn: model.getLineMaxColumn(line),
      }
    }),
  )
}

/**
 * A Monaco editor on `path`, mounted in `host` (ADS's `CodeEditor`): saved with ⌘S, its errors
 * marked and listed in Problems, re-read when the file changes on disk while clean.
 */
export function useCodeEditor(host: RefObject<HTMLDivElement | null>, path: string): CodePhase {
  const [phase, setPhase] = useState<CodePhase>('loading')
  const open = useRef<Open | null>(null)
  // Its own file's writes alone: a compile writes hundreds, and each would read this one again.
  const revision = useProjectStore(() => fileRevision(path))

  useEffect(() => {
    const node = host.current
    if (!node) return
    let cancelled = false
    let loaded: Monaco | null = null
    const watching: IDisposable[] = []

    const mount = async (text: string) => {
      const { monaco } = await import('./monacoSetup')
      if (cancelled) return
      loaded = monaco
      const held = holdModel(monaco, path, text)
      // 🛑 Its OWN node under the host, never the host itself: Monaco marks the element it is
      // given and STRIPS it on dispose, so two editors sharing one host leave the survivor dead.
      const mounted = node.ownerDocument.createElement('div')
      mounted.className = 'absolute inset-0'
      node.append(mounted)
      // ADS's options, and its default font size: 12 px on macOS, as every Monaco.
      const view = monaco.editor.create(mounted, {
        model: held.model,
        theme: STUDIO_THEME,
        automaticLayout: true,
        minimap: { enabled: false },
        // The bar the minimap would have filled: empty, it reads as a second border down the side.
        overviewRulerLanes: 0,
        overviewRulerBorder: false,
        hideCursorInOverviewRuler: true,
        scrollBeyondLastLine: false,
        fontLigatures: true,
        tabSize: 2,
        renderWhitespace: 'selection',
      })
      const { model } = held
      const refreshDirty = () => markDocumentModified('code', path, isDirty(held))
      open.current = { editor: view, held, refreshDirty }
      let compileTimer = 0
      const save = async () => {
        try {
          await saveCodeFile(path)
        } catch (error) {
          const line = failedSaveLine({
            document: { kind: 'code', path },
            error: messageOf(error),
            beside: false,
          })
          if (line) writeLog('error', 'code', line)
        }
      }
      const reveal = () => {
        const spot = takeReveal(path)
        if (!spot) return
        view.revealPositionInCenter({ lineNumber: spot.line, column: spot.column })
        view.setPosition({ lineNumber: spot.line, column: spot.column })
        view.focus()
      }
      view.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => void save())
      watching.push(
        model.onDidChangeContent(() => {
          refreshDirty()
          window.clearTimeout(compileTimer)
          compileTimer = window.setTimeout(
            () => markCompileErrors(monaco, path, model),
            COMPILE_DELAY,
          )
        }),
        monaco.editor.onDidChangeMarkers(() => publishProblems(monaco)),
        { dispose: onReveal(changed => changed === path && reveal()) },
        { dispose: () => window.clearTimeout(compileTimer) },
      )
      markCompileErrors(monaco, path, model)
      refreshDirty()
      setPhase('ready')
      reveal()
    }

    const start = async () => {
      let text: string
      try {
        text = await readText(projectFs(), path)
      } catch {
        // The file is gone or unreadable: the tab says so instead of an empty editor.
        if (!cancelled) setPhase('missing')
        return
      }
      try {
        await mount(text)
      } catch {
        // Said on screen rather than swallowed: an editor that never appears is the one failure
        // an author cannot work around.
        if (!cancelled) setPhase('failed')
      }
    }
    void start()
    return () => {
      cancelled = true
      for (const one of watching) one.dispose()
      const current = open.current
      open.current = null
      if (!current) return
      current.editor.dispose()
      node.replaceChildren()
      releaseModel(path)
      // A model let go takes its markers with it: the list must not name a tab no longer open.
      if (loaded) publishProblems(loaded)
    }
  }, [host, path])

  useEffect(() => {
    const current = open.current
    if (!current || isDirty(current.held)) return
    let alive = true
    const reread = async () => {
      try {
        const text = await readText(projectFs(), path)
        if (!alive || isDirty(current.held)) return
        replaceText(current.held, text)
        current.refreshDirty()
      } catch {
        // Deleted or moved: the Content Browser closes the tab; the buffer stays until then.
      }
    }
    void reread()
    return () => {
      alive = false
    }
  }, [revision, path])

  return phase
}
