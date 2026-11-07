import { useImports } from './importQueue'
import { ImportProgressRow } from './ImportProgressRow'

/**
 * What the import of the files just brought in is doing — ADS's `ImportProgress`. It sits above
 * the browser, where the files it describes are about to appear, and takes no height when
 * nothing is on its way.
 */
export function ImportProgress() {
  const progress = useImports(state => state.progress)

  const entries = Object.values(progress)

  if (entries.length === 0) return null

  return (
    <div className="border-border shrink-0 border-b">
      {/* A dropped folder queues every file at once, which would push the browser out of the
          panel. `pr-2` for the reason `PANEL_SCROLL` carries it: on macOS the scrollbar is drawn
          OVER the content, and here it would land on the button that dismisses a failed row. */}
      <ul className="max-h-40 overflow-y-auto pr-2">
        {entries.map(entry => (
          <ImportProgressRow key={entry.id} entry={entry} />
        ))}
      </ul>
    </div>
  )
}
