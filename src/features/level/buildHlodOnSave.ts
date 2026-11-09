import { onAction, runQuietly } from '@/core/actions/registry'

/**
 * The scene's HLOD built again in the background after each save that changed its world, as a
 * person never has to ask for it: its row in the status line says it runs, and stops it.
 */
export function buildHlodOnSave(): () => void {
  return onAction(event => {
    if (event.name === 'level.save' && event.result.ok)
      void runQuietly('level.buildHlod', { ifChanged: true, background: true })
  })
}
