import type { Project } from '@/model/project'
import type { AssetSource } from '@/runtime/build'
import type { Level, Vec3 } from '@/model/level'
import { offScreenHost } from '@/engines/core/offScreenHost'
import type { TaskWatch } from '@shared/domain/taskProgress'
import { loadEngine } from './loadEngine'
import type { Projection } from './mainProjection'
import { createViewport, type ViewportEvents } from './viewport'
import { readyOrFault } from './worldFaults'

/**
 * The reference image of a level: every pixel the mean of `factor²` whole frames, the engine's
 * approximations off (`WorldOptions.reference`). A world takes that mode at its making alone, so
 * the level is drawn in one of its own, out of sight, let go once the picture is in — or at once
 * when stopped: the engine offers no other way to end a capture (`docs/fr/ecarts-moteur.md`).
 */

export type ReferenceShot = {
  level: Level
  project: Pick<Project, 'engine'> | null
  /** Whether it is lit as a model open alone is, holding no light of its own. */
  studio: boolean
  look: { position: Vec3; target: Vec3 }
  lens: { fov: number; near: number }
  projection: Projection
  width: number
  height: number
  /** Samples per pixel and axis, a power of two. */
  factor: number
}

/** What the engine tells of a capture's way: its world open, its level whole, its picture taken. */
const STEPS = 3

/** Draws `shot` and answers its PNG. Stopped by `watch.signal`: its world goes at once. */
export async function takeReference(
  shot: ReferenceShot,
  assets: AssetSource,
  events: ViewportEvents,
  { signal, onStep }: TaskWatch,
): Promise<Blob> {
  const engine = await loadEngine()
  signal?.throwIfAborted()
  const { width, height, level, project, factor } = shot
  const host = offScreenHost(width, height)
  host.setAttribute('aria-hidden', 'true')
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  canvas.style.cssText = 'display:block;width:100%;height:100%'
  host.append(canvas)
  let close = () => host.remove()
  try {
    const view = createViewport(engine, canvas, assets, events, {
      project,
      level,
      reference: factor,
    })
    close = () => {
      close = () => {}
      try {
        view.dispose()
      } finally {
        host.remove()
      }
    }
    // A world let go may leave what it awaited unsettled: the stop ends the wait itself.
    const stopped = new Promise<never>((_, reject) =>
      signal?.addEventListener(
        'abort',
        () => {
          reject(signal.reason)
          close()
        },
        { once: true },
      ),
    )
    stopped.catch(() => {})
    if (shot.studio) view.lightAsStudio()
    view.sync(level, [])
    view.placeCamera(shot.look.position, shot.look.target)
    view.setLens(shot.lens.fov, shot.lens.near)
    view.setProjection(shot.projection)
    if ((await readyOrFault(view.world).outcome) === 'fault')
      throw new Error('The world of the reference image could not open (the Output Log says why)')
    signal?.throwIfAborted()
    onStep?.(1, STEPS)
    await Promise.race([view.settled(), stopped])
    // Then the engine's own: its geometry cut, joined and read for this view.
    await Promise.race([view.world.awaitPages(), stopped])
    signal?.throwIfAborted()
    // Settings the engine refused open a world without them (`openEditorWorld`): its picture
    // would be an ordinary one. The world is ready before its session opens, and says its mode
    // from that session on: it is asked once the level is whole.
    if (!view.world.reference)
      throw new Error('The engine opened no reference mode: a setting of the project is refused')
    onStep?.(2, STEPS)
    const picture = await view.screenshot(width, height)
    signal?.throwIfAborted()
    return picture
  } finally {
    close()
  }
}
