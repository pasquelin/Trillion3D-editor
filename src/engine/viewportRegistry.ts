import type { Viewport } from './viewport'

/** Where the level viewport is: none mounted, starting the engine, ready, or unable to start. */
export type ViewportStatus = 'closed' | 'starting' | 'ready' | 'unsupported' | 'failed'

/** The level viewport mounted now, for the actions that need it (frame, screenshot, camera). */
let current: Viewport | null = null
let status: ViewportStatus = 'closed'
const waiting = new Set<() => void>()

/** How long a call made with a level open but its viewport not yet mounted waits for it. */
const MOUNT_GRACE_MS = 5000

const watchers = new Set<() => void>()
let unhearSize: (() => void) | null = null

export const currentViewport = () => current

/** Hears the viewport come and go, and the size its image is drawn at change. */
export function watchViewport(listener: () => void): () => void {
  watchers.add(listener)
  return () => watchers.delete(listener)
}

const changed = () => {
  for (const watcher of [...watchers]) watcher()
}

/** Set by the level document as its viewport starts, mounts, fails or goes. */
export function setViewportStatus(next: ViewportStatus, viewport: Viewport | null = null): void {
  status = next
  if (viewport !== current) {
    unhearSize?.()
    unhearSize = viewport?.onRenderSize(changed) ?? null
  }
  current = viewport
  changed()
  if (next === 'starting') return
  for (const wake of [...waiting]) wake()
}

/** Why a viewport action cannot run now, or null: while the viewport starts, the action waits. */
export function viewportUnavailable(levelOpen: boolean): string | null {
  if (status === 'ready' || status === 'starting') return null
  if (status === 'unsupported') return 'This browser has no WebGPU: the viewport cannot start'
  if (status === 'failed') return 'The viewport failed to start (the Output Log says why)'
  return levelOpen ? null : 'No scene is open'
}

/**
 * The viewport, waiting while it starts — an agent's call made right after opening a project
 * lands before the engine is up — and for a short grace when a level is open but its document
 * has not mounted yet.
 */
export async function requireViewport(): Promise<Viewport> {
  if (status === 'starting' || status === 'closed') {
    await new Promise<void>(done => {
      const wake = () => {
        waiting.delete(wake)
        clearTimeout(timer)
        done()
      }
      waiting.add(wake)
      const timer = status === 'closed' ? setTimeout(wake, MOUNT_GRACE_MS) : undefined
    })
  }
  if (current) return current
  throw new Error(viewportUnavailable(false) ?? 'The viewport is not open')
}
