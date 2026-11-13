import type { Light, Object3D, World } from 'trillion3d'
import { runEach } from '@shared/collections'
import { ACTOR_ID } from './build'

/**
 * What a light reads from files for itself — its source picture, its light-function image and the
 * material made of it —, and when it is freed: per world, since the world that draws a light is
 * the one whose frames may still sample what it read.
 */

type Held = { dispose(): void }

/** The world a dropped light's files wait on: drawn once more without it before they go. */
export type LightWorld = Pick<World, 'onFrame' | 'invalidate'>

/** A frame's verdict (`FrameMetrics.frameVerdict`), which the engine does not export by name. */
type Verdict = NonNullable<
  Parameters<Parameters<LightWorld['onFrame']>[0]>[0]['metrics']['frameVerdict']
>

/** The verdicts of a frame that waits on the device (`heldOnAnswer` on a compile, `targetsAwaited`):
 *  the engine may still draw what it was handed once the answer comes. Any other frame — a drawn
 *  one, or a `still` one, which draws nothing new — samples nothing of what was dropped. */
const WAITING: ReadonlySet<Verdict> = new Set<Verdict>(['heldOnAnswer', 'targetsAwaited'])

/**
 * What waits is freed at the latest this long after the first drop, whatever the frames say: a
 * hidden view sends none, and a stream of held ones must not pile textures up either.
 */
const FREE_AFTER_MS = 1000

/**
 * What a light is given by its files: the reads (awaited by whoever hands the light back), the
 * placing of a light function from a material file (which needs the light in a scene, so it is
 * awaited apart), what it read for itself, the list of live lights it leaves when dropped, and
 * whether it was dropped, so that a file still on its way is freed as it lands.
 */
type LightRecord = {
  reads: Promise<void>
  placed: Promise<void>
  held: Held[]
  gone: boolean
  live: Set<LightRecord>
}
const lights = new WeakMap<Object3D, LightRecord>()

type WorldLights = {
  /** Every light built for the world and not yet dropped. */
  live: Set<LightRecord>
  /** What objects that left read, waiting for a frame that drew an image without them. */
  waiting: Held[]
  off: (() => void) | null
  timer: ReturnType<typeof setTimeout> | null
  disposed: boolean
}
const worlds = new WeakMap<LightWorld, WorldLights>()

function stateOf(world: LightWorld): WorldLights {
  let state = worlds.get(world)
  if (!state) {
    state = { live: new Set(), waiting: [], off: null, timer: null, disposed: false }
    worlds.set(world, state)
  }
  return state
}

/** Every one freed, though one refuses: the first refusal is thrown once all went. */
const disposeAll = (held: Iterable<Held>): void => runEach(held, one => one.dispose())

/**
 * A light built for `world`: `reads` are its files' reads, `placed` the wearing of a light
 * function from a material file. On a world already disposed it is born dropped: whatever it
 * reads is freed as it lands.
 */
export function registerLight(
  light: Light,
  world: LightWorld,
  reads: Promise<void>,
  placed: Promise<void>,
): void {
  const state = stateOf(world)
  const record: LightRecord = { reads, placed, held: [], gone: state.disposed, live: state.live }
  lights.set(light, record)
  if (!state.disposed) state.live.add(record)
}

/** Resolves once the files of the light `object` are on it (at once for any other object). */
export const lightReady = (object: Object3D): Promise<void> =>
  lights.get(object)?.reads ?? Promise.resolve()

/** As `lightReady`, and its light function from a material file worn (the light must hang in a
 *  scene for that, so only a caller whose lights do awaits this). */
export const lightPlaced = async (object: Object3D): Promise<void> => {
  await lightReady(object)
  await lights.get(object)?.placed
}

/** Takes the files of the lights `object` carries — itself, and the actors it holds. */
function takeFiles(object: Object3D, into: Held[]): void {
  const record = lights.get(object)
  if (record) {
    record.gone = true
    record.live.delete(record)
    into.push(...record.held)
    record.held = []
  }
  // Only actor objects: a model's own tree holds none of our lights.
  for (const child of object.children)
    if (typeof child.userData[ACTOR_ID] === 'string') takeFiles(child, into)
}

/**
 * What an object that left read for itself — a light's files, a mesh's own material — freed after
 * `world`'s next frame that drew an image, which may still sample it (asked for, as a view drawing
 * on demand would not come), or after a second without any frame, or at once without a world or
 * on a disposed one.
 */
export function freeAfterFrame(held: readonly Held[], world?: LightWorld): void {
  if (held.length === 0) return
  const state = world ? stateOf(world) : undefined
  if (!world || !state || state.disposed) return disposeAll(held)
  state.waiting.push(...held)
  state.off ??= world.onFrame(frame => {
    // The engine keeps drawing what it was handed while the device owes it an answer.
    const verdict = frame.metrics?.frameVerdict
    if (verdict && WAITING.has(verdict)) return
    releaseWaiting(state)
  })
  state.timer ??= setTimeout(() => releaseWaiting(state), FREE_AFTER_MS)
  world.invalidate()
}

/** What waits on the world freed, taken out of its list first: freed once, though one refuses. */
function releaseWaiting(state: WorldLights): void {
  state.off?.()
  state.off = null
  if (state.timer !== null) clearTimeout(state.timer)
  state.timer = null
  const { waiting } = state
  state.waiting = []
  disposeAll(waiting)
}

/**
 * An object leaves the scene for good: the lights it carries are dropped with it, what they read
 * freed after `world`'s next frame (`freeAfterFrame`). Before `destroy()`: a node destroyed refuses
 * to be walked.
 */
export function releaseObject(object: Object3D, world?: LightWorld): void {
  const held: Held[] = []
  takeFiles(object, held)
  freeAfterFrame(held, world)
  object.removeFromParent()
}

/**
 * The world is going (dispose it first: its device gives back what the GPU holds, and a texture's
 * own `dispose` then only journals): every light built for it, live or pending, is freed now,
 * and what lands later is freed as it lands.
 */
export function disposeWorldLights(world: LightWorld): void {
  const state = stateOf(world)
  state.disposed = true
  for (const record of state.live) {
    record.gone = true
    state.waiting.push(...record.held)
    record.held = []
  }
  state.live.clear()
  releaseWaiting(state)
}

/** Keeps what was read for `light` to be freed with it; false, and nothing kept, if it is gone. */
export function keep(light: Light, held: Held[]): boolean {
  const record = lights.get(light)
  if (!record || record.gone) {
    disposeAll(held)
    return false
  }
  record.held.push(...held)
  return true
}
