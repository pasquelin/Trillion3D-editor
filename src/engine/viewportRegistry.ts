import type { SceneViewport, Viewport } from './viewport'

/** Where the level viewport is: none mounted, starting the engine, ready, or unable to start. */
export type ViewportStatus = 'closed' | 'starting' | 'ready' | 'unsupported' | 'failed'

/**
 * The view the actions reach now (frame, screenshot, camera): the one of the tab in front that
 * edits a level document — the scene's own, a sequence's drawn in the scene's world, a model's.
 */
let current: Viewport | null = null
let status: ViewportStatus = 'closed'

/** How long a call made with a level open but its viewport not yet mounted waits for it. */
const MOUNT_GRACE_MS = 5000

/** How long a call waits for a level's own view once it starts: the engine's load, its eye placed. */
export const START_LIMIT_MS = 60_000

/**
 * How long a call waits for the view the actions reach once it starts: a few seconds, what an
 * engine's first start takes, its GPU measured — far under an agent's own call (`CALL_WAIT_SECONDS`),
 * which hears why rather than a call given up.
 */
export const START_WAIT_MS = 10_000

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
  if (at === 'unsupported')
    return 'The engine cannot draw with WebGPU in this browser: the viewport cannot start (the Output Log says why)'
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
 * Waits on the view `read` says: for a short grace while it is not mounted yet, then while it
 * starts, `limit` at most — no call, nor what it listens to, waits for ever —, until it stands or
 * can stand no more: unable to start, or started then gone.
 */
async function viewSettled(
  read: () => { status: ViewportStatus; viewport: unknown },
  limit: number,
): Promise<void> {
  let started = read().status !== 'closed'
  const settled = () => {
    const { status: now, viewport } = read()
    if (viewport !== null || now === 'unsupported' || now === 'failed') return true
    return now === 'closed' && started
  }
  if (settled()) return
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
      timer = setTimeout(wake, started ? limit : MOUNT_GRACE_MS)
    }
    const stop = watchViewport(() => {
      if (settled()) return wake()
      if (started || read().status === 'closed') return
      started = true
      bound()
    })
    bound()
  })
}

/**
 * The viewport the actions reach, waiting on it (`viewSettled`) while it starts — an agent's call
 * made right after opening a project lands before the engine is up —, `START_WAIT_MS` at most, and
 * for a short grace when a level is open but its document has not mounted yet; refused then,
 * saying why and what to open.
 */
export async function requireViewport(): Promise<Viewport> {
  await viewSettled(() => ({ status, viewport: current }), START_WAIT_MS)
  if (current) return current
  if (status === 'starting')
    throw new Error(
      `The viewport is still starting after ${START_WAIT_MS / 1000} s: call again once a scene's, a model's or a Level Sequence's tab is in front and shows its view (editor.showDocument brings one forward)`,
    )
  throw new Error(
    unavailableAt(status, true) ??
      'No viewport is shown: the tab in front shows no scene. Open a scene (level.open) or a Level Sequence (files.open), or bring the tab of one forward (editor.showDocument), then call again',
  )
}

/**
 * The own view of the level document `document` — its tab's, whose world its sky and engine
 * settings are written on —, waiting on that view as `requireViewport` waits on the actions' own,
 * `START_LIMIT_MS` at most once it starts. What a read or a measure of the level's world reaches
 * whichever view is in front, a sequence's stage being a world of no level.
 */
export async function requireLevelView(document: string): Promise<SceneViewport> {
  await viewSettled(() => ownedView(document), START_LIMIT_MS)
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
