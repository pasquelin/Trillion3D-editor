import { create } from 'zustand'
import type { Monaco } from './monacoSetup'

/** One thing wrong with a script, where an editor opens it — ADS's `CodeProblem`, by path. */
export type CodeProblem = {
  path: string
  message: string
  line: number
  column: number
  severity: 'error' | 'warning'
}

/** What the type worker and the play compiler have to say, over every open script. */
export const useCodeProblems = create<{ problems: readonly CodeProblem[] }>(() => ({
  problems: [],
}))

/** The project path a model was made for (`codeModels.holdModel` writes the URI). */
const pathOf = (uriPath: string): string =>
  uriPath.replace(/^\//, '').split('/').map(decodeURIComponent).join('/')

/**
 * The whole list again, never a delta — ADS's `CodeEditor.problems`: every model of the page,
 * warnings and errors, since a script left unsaved in a closed tab still holds what is wrong.
 */
export function publishProblems(monaco: Monaco): void {
  const problems = monaco.editor
    .getModelMarkers({})
    .filter(marker => marker.severity >= monaco.MarkerSeverity.Warning)
    .map((marker): CodeProblem => ({
      path: pathOf(marker.resource.path),
      message: marker.message,
      line: marker.startLineNumber,
      column: marker.startColumn,
      severity: marker.severity === monaco.MarkerSeverity.Error ? 'error' : 'warning',
    }))
  useCodeProblems.setState({ problems })
}
