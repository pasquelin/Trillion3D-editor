import * as monaco from 'monaco-editor'
import EditorWorker from 'monaco-editor/editor/editor.worker?worker'
import CssWorker from 'monaco-editor/language/css/css.worker?worker'
import HtmlWorker from 'monaco-editor/language/html/html.worker?worker'
import JsonWorker from 'monaco-editor/language/json/json.worker?worker'
import TsWorker from 'monaco-editor/language/typescript/ts.worker?worker'
import { cachedToken, onPaletteChange } from '@/engines/core/palette'
import GAME_TYPES from '@/runtime/game.d.ts?raw'

/**
 * Monaco, made ready once: its workers bundled by Vite (never fetched from a CDN, which the
 * page's isolation would refuse), the studio theme, and the script API as an extra library so
 * `import { defineScript } from '@game'` completes and type-checks. Loaded on the first code tab.
 */
export type Monaco = typeof monaco

export const STUDIO_THEME = 'trillion3d-studio'

const WORKERS: Record<string, () => Worker> = {
  typescript: () => new TsWorker(),
  javascript: () => new TsWorker(),
  json: () => new JsonWorker(),
  css: () => new CssWorker(),
  scss: () => new CssWorker(),
  less: () => new CssWorker(),
  html: () => new HtmlWorker(),
}

Object.assign(self, {
  MonacoEnvironment: {
    getWorker: (_id: string, label: string) => (WORKERS[label] ?? (() => new EditorWorker()))(),
  },
})

/**
 * 🛑 Monaco's own dark theme with the studio's colours over it — ADS's `defineStudioTheme`. The
 * caret line is a FILL whose BORDER takes the same colour: Monaco's dark theme draws that one as a
 * rule above and below, which reads as a rectangle around the line. `chassis` and not `elevated`
 * — the latter is the hover tone, and reads as a band across the width.
 */
function defineTheme(): void {
  const line = cachedToken('--color-chassis')

  monaco.editor.defineTheme(STUDIO_THEME, {
    base: 'vs-dark',
    inherit: true,
    rules: [],
    colors: {
      'editor.background': cachedToken('--color-surface'),
      'editor.foreground': cachedToken('--color-text'),
      'editorLineNumber.foreground': cachedToken('--color-muted'),
      'editorLineNumber.activeForeground': cachedToken('--color-text'),
      'editor.lineHighlightBackground': line,
      'editor.lineHighlightBorder': line,
    },
  })
  monaco.editor.setTheme(STUDIO_THEME)
}

function configureTypeScript(): void {
  const { typescript } = monaco
  const defaults = typescript.typescriptDefaults
  defaults.setCompilerOptions({
    target: typescript.ScriptTarget.ES2020,
    module: typescript.ModuleKind.ESNext,
    moduleResolution: typescript.ModuleResolutionKind.NodeJs,
    strict: true,
    noEmit: true,
    allowNonTsExtensions: true,
    // What makes a missing hook or a browser global red: a game script reaches the page through
    // `@game` and nothing else, as in ADS.
    lib: ['es2020'],
  })
  // Without it a model made after the worker started is typed against an empty world.
  defaults.setEagerModelSync(true)
  defaults.addExtraLib(GAME_TYPES, 'file:///node_modules/@types/trillion3d-game/index.d.ts')
}

defineTheme()
onPaletteChange(defineTheme)
configureTypeScript()

export { monaco }
