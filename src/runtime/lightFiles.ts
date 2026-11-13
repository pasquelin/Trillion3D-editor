import type { Light, Object3D } from 'trillion3d'
import { cachedOn } from '@/engines/core/cachedOn'
import { runEach } from '@shared/collections'
import { freeAfterFrame, freeWithWorld, isDisposed, type FrameWorld, type Held } from './afterFrame'
import { ACTOR_ID } from './build'

/**
 * What a light reads from files for itself — its source picture, its light-function image and the
 * material made of it —, and when it is freed: after a frame of the world that draws the light
 * (`freeAfterFrame`), whose frames may still sample what it read.
 */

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

/** Every light built for each world and not yet dropped. */
const liveLights = new WeakMap<FrameWorld, Set<LightRecord>>()

/**
 * A light built for `world`: `reads` are its files' reads, `placed` the wearing of a light
 * function from a material file. On a world already disposed it is born dropped: whatever it
 * reads is freed as it lands.
 */
export function registerLight(
  light: Light,
  world: FrameWorld,
  reads: Promise<void>,
  placed: Promise<void>,
): void {
  const gone = isDisposed(world)
  const live = cachedOn(liveLights, world, () => new Set<LightRecord>())
  const record: LightRecord = { reads, placed, held: [], gone, live }
  lights.set(light, record)
  if (!gone) live.add(record)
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
 * An object leaves the scene for good: the lights it carries are dropped with it, what they read
 * freed after `world`'s next frame (`freeAfterFrame`). Before `destroy()`: a node destroyed refuses
 * to be walked.
 */
export function releaseObject(object: Object3D, world?: FrameWorld): void {
  const held: Held[] = []
  takeFiles(object, held)
  freeAfterFrame(held, world)
  object.removeFromParent()
}

/**
 * The world is going (dispose it first: its device gives back what the GPU holds, and a texture's
 * own `dispose` then only journals): every light built for it, live or pending, is freed now with
 * whatever waits on its frames (`freeWithWorld`), and what lands later is freed as it lands.
 */
export function disposeWorldLights(world: FrameWorld): void {
  const held: Held[] = []
  const live = liveLights.get(world)
  for (const record of live ?? []) {
    record.gone = true
    held.push(...record.held)
    record.held = []
  }
  live?.clear()
  freeWithWorld(world, held)
}

/** Keeps what was read for `light` to be freed with it; false, and nothing kept, if it is gone. */
export function keep(light: Light, held: Held[]): boolean {
  const record = lights.get(light)
  if (!record || record.gone) {
    runEach(held, one => one.dispose())
    return false
  }
  record.held.push(...held)
  return true
}
