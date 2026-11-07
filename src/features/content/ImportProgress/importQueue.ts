import { create } from 'zustand'
import { withoutKey } from '@shared/collections'
import { defined } from '@shared/guards'

/**
 * The files on their way into the project, from the disk or from the account's library — what
 * ADS's `useMedia.progress` holds for its ingests. A row lives from the moment the file is queued
 * until it is written; a failure stays until it is dismissed, since nothing else would ever clear
 * it.
 */
type ImportStage = 'queued' | 'writing' | 'fetching' | 'failed'

export type ImportRow = {
  id: string
  name: string
  stage: ImportStage
  /** Why it failed, as the i18n key of a sentence, when that is known. */
  reason?: string
}

type ImportsState = { progress: Record<string, ImportRow> }

export const useImports = create<ImportsState>(() => ({ progress: {} }))

const set = useImports.setState

let next = 0

/** Queues one row per file, in order; returns their ids. */
export function queueImports(names: readonly string[]): string[] {
  const rows: ImportRow[] = names.map(name => ({
    id: `import-${(next += 1)}`,
    name,
    stage: 'queued',
  }))
  set(state => ({
    progress: { ...state.progress, ...Object.fromEntries(rows.map(row => [row.id, row])) },
  }))
  return rows.map(row => row.id)
}

/** Whether the file may still be written: false once its row was stopped, which removed it. */
export function startImport(id: string, stage: 'writing' | 'fetching' = 'writing'): boolean {
  const { progress } = useImports.getState()
  const row = progress[id]
  if (!row) return false
  set({ progress: { ...progress, [id]: { ...row, stage } } })
  return true
}

export function endImport(id: string, failed: boolean, reason?: string): void {
  set(state => {
    const row = state.progress[id]
    if (!row) return {}
    return {
      progress: failed
        ? {
            ...state.progress,
            [id]: { ...row, stage: 'failed', ...defined({ reason }) },
          }
        : withoutKey(state.progress, id),
    }
  })
}

/**
 * Stops a queued file, or dismisses a failed one. Dropped from the list at once, as ADS drops
 * its row: waiting for the import to reach it would leave a button on screen that did its job.
 */
export function cancelImport(id: string): void {
  set(state => ({ progress: withoutKey(state.progress, id) }))
}
