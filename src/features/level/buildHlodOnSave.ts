import { onAction, runQuietly } from '@/core/actions/registry'

/**
 * Off until the engine pin caps a cell's HLOD atlas at 1024 (engine session, 2026-11-09): before
 * it, a city's build takes half an hour and runs out of the page's memory.
 */
const ON_SAVE = false

/**
 * The scene's HLOD built again in the background after each save that changed its world, as a
 * person never has to ask for it: its row in the status line says it runs, and stops it.
 */
export function buildHlodOnSave(): () => void {
  return onAction(event => {
    if (ON_SAVE && event.name === 'level.save' && event.result.ok)
      void runQuietly('level.buildHlod', { ifChanged: true, background: true })
  })
}
