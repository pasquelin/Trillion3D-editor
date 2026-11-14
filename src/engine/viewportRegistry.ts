import type { SceneViewport, Viewport } from './viewport'

/** Where the level viewport is: none mounted, starting the engine, ready, or unable to start. */
export type ViewportStatus = 'closed' | 'starting' | 'ready' | 'unsupported' | 'failed'

/**
 * The view the actions reach now (frame, screenshot, camera): the one of the tab in front that
 * edits a level document — the scene's own, a sequence's drawn in the scene's world, a model's.
 */
let current: Viewport | null = null
let status: ViewportStatus = 'closed'
const waiting = new Set<() => void>()

/** How long a call made with a level open but its viewport not yet mounted waits for it. */
const MOUNT_GRACE_MS = 5000

/** How long a call waits for a level's own view once it starts: the engine's load, its eye placed. */
export const START_LIMIT_MS = 60_000

const watchers = new Set<() => void>()
let unhearSize: (() => void) | null = null

/** A level document's own view — its world with it — and where it is, by the document it shows. */
type Owned = { viewport: SceneViewport | null; status: ViewportStatus }

const CLOSED: Owned = { viewport: null, status: 'closed' }

/**
 * Each level document's own view: what a view borrowing its world finds it by (a sequence's tab
 * draws the scene's world into a canvas of its own, `SceneViewport.addView`).
 */
const owned = new Map<string, Owned>()

export const currentViewport = () => current

/** The navigation of the view the actions reach, for the commands that drive it. */
export const currentNavigation = () => current?.navigation ?? null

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

/** Set by a level document's own view as it starts, mounts, fails or goes, edited or not. */
export function setOwnedView(
  document: string,
  next: ViewportStatus,
  viewport: SceneViewport | null = null,
): void {
  if (next === 'closed') owned.delete(document)
  else owned.set(document, { viewport, status: next })
  changed()
}

/** The view `document`'s own tab mounted, and where it is; closed while none is. The same object
 *  until it changes: what `useSyncExternalStore` reads. */
export const ownedView = (document: string): Owned => owned.get(document) ?? CLOSED

/** Why a view at `at` cannot be reached now, or null: while it starts, the action waits. */
function unavailableAt(at: ViewportStatus, levelOpen: boolean): string | null {
  if (at === 'ready' || at === 'starting') return null
  if (at === 'unsupported') return 'This browser has no WebGPU: the viewport cannot start'
  if (at === 'failed') return 'The viewport failed to start (the Output Log says why)'
  return levelOpen ? null : 'No scene is open'
}

/** Why a viewport action cannot run now, or null: while the viewport starts, the action waits. */
export const viewportUnavailable = (levelOpen: boolean): string | null =>
  unavailableAt(status, levelOpen)

/**
 * `viewportUnavailable` for the own view of the level document `document` (`requireLevelView`),
 * whichever view the actions reach: a sequence's stage, a world of its own, stands for none.
 */
export const levelViewUnavailable = (document: string, levelOpen: boolean): string | null =>
  unavailableAt(ownedView(document).status, levelOpen)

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

/**
 * The own view of the level document `document` — its tab's, whose world its sky and engine
 * settings are written on —, waiting on that view as `requireViewport` waits on the actions' own:
 * for a short grace while its tab has not mounted yet, then while it starts, `START_LIMIT_MS` at
 * most — no call, nor what it listens to, waits for ever. What a read or a measure of the level's
 * world reaches whichever view is in front, a sequence's stage being a world of no level.
 */
export async function requireLevelView(document: string): Promise<SceneViewport> {
  let started = ownedView(document).status !== 'closed'
  // Settled once it stands, or once it can stand no more: unable to start, or started then gone.
  const settled = () => {
    const { status: now, viewport } = ownedView(document)
    if (viewport !== null || now === 'unsupported' || now === 'failed') return true
    return now === 'closed' && started
  }
  if (!settled()) {
    await new Promise<void>(done => {
      let timer: ReturnType<typeof setTimeout> | undefined
      const wake = () => {
        stop()
        clearTimeout(timer)
        done()
      }
      // The grace while it is not mounted, the bound once it starts: each from its own beginning.
      const bound = () => {
        clearTimeout(timer)
        timer = setTimeout(wake, started ? START_LIMIT_MS : MOUNT_GRACE_MS)
      }
      const stop = watchViewport(() => {
        if (settled()) return wake()
        if (started || ownedView(document).status === 'closed') return
        started = true
        bound()
      })
      bound()
    })
  }
  const own = ownedView(document)
  if (own.viewport) return own.viewport
  if (own.status === 'starting')
    throw new Error(
      `The view of the level edited is still starting after ${START_LIMIT_MS / 1000} s: call again once its tab shows the scene`,
    )
  throw new Error(
    unavailableAt(own.status, true) ?? 'The view of the level edited is not open: open its tab',
  )
}
