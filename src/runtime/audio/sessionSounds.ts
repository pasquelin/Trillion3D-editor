import type { ActorHandle } from '@game'
import type { Object3D, World } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import type { Actor, ActorOf } from '@/model/level'
import type { ProjectAudio, SoundGroup } from '@/model/sound'
import type { AssetSource } from '../build'
import type { ScriptLog } from '../scripting'
import type { Vec3 } from './attenuation'
import { createGameSounds, poseOf } from './gameSounds'
import { soundLoader } from './pageContext'
import { pageMixer, setPageAudio } from './pageMixer'
import { createSoundWorld, type AmbientEntry, type VolumeEntry } from './soundWorld'

/** An actor of the run, as the session holds it. */
type Held = { actor: Actor; object: Object3D; alive: boolean }

/**
 * Whether `point` stands inside an Audio Volume's box, read in its object's own frame — its
 * turn and its scale included.
 */
export function volumeContains(engine: Engine, object: Object3D, extent: Vec3) {
  return (point: Vec3): boolean => {
    object.updateWorldMatrix(true, false)
    const local = object.worldToLocal(engine.math.vector3(...point))
    return (
      Math.abs(local.x) <= extent[0] &&
      Math.abs(local.y) <= extent[1] &&
      Math.abs(local.z) <= extent[2]
    )
  }
}

/**
 * Whether something the world draws stands between two points: the occlusion trace, on the
 * engine's ray query (a frame or so late, never waited on).
 */
export function drawnBetween(
  engine: Engine,
  world: World,
  skip: () => readonly Object3D[] = () => [],
) {
  return async (from: Vec3, to: Vec3): Promise<boolean> => {
    const along: Vec3 = [to[0] - from[0], to[1] - from[1], to[2] - from[2]]
    const reach = Math.hypot(...along)
    if (reach < 0.2) return false
    const ray = engine.math.ray(
      engine.math.vector3(...from),
      engine.math.vector3(along[0] / reach, along[1] / reach, along[2] / reach),
    )
    // Short of the sound itself, so the object it stands on does not hide it.
    const hit = await world.raycast(ray, { reach: reach - 0.1, skip: skip() })
    return hit !== null
  }
}

/**
 * A run's sounds: the project's sound classes applied, the scene's Ambient Sounds playing from the
 * start, the Audio Volumes round the listener — the game's camera —, and what `game.audio`,
 * `game.sound` and `game.playSound` hand the scripts. The page's one mixer serves the editor's play
 * mode and an exported game alike.
 */
export function createSessionSounds(deps: {
  engine: Engine
  world: World
  assets: AssetSource
  log: ScriptLog
  audio: ProjectAudio | undefined
  actors: () => Iterable<Held>
  objectOf(actor: ActorHandle | string): Object3D | null
}) {
  const { engine, world, assets, log } = deps
  setPageAudio(deps.audio)
  const sounds = createSoundWorld({
    mixer: pageMixer,
    load: soundLoader(assets),
    warn: text => log('warning', text),
    listener: () => poseOf(world.camera),
    blocked: drawnBetween(engine, world),
  })
  const alive = () => [...deps.actors()].filter(held => held.alive)
  const ambient = (held: Held): (AmbientEntry & { object: Object3D }) | null =>
    held.actor.kind === 'ambientSound'
      ? { actor: held.actor, object: held.object, pose: () => poseOf(held.object) }
      : null
  sounds.syncAmbient(alive().flatMap(held => ambient(held) ?? []))
  sounds.syncVolumes(
    alive().flatMap((held): VolumeEntry[] =>
      held.actor.kind === 'audioVolume'
        ? [{ actor: held.actor, contains: volumeContains(engine, held.object, held.actor.extent) }]
        : [],
    ),
  )
  const game = createGameSounds({
    world: sounds,
    mixer: pageMixer,
    log,
    ambient: name => {
      const found = alive().find(
        held => held.actor.name === name && held.actor.kind === 'ambientSound',
      )
      const entry = found && ambient(found)
      return entry
        ? { actor: entry.actor satisfies ActorOf<'ambientSound'>, object: entry.object }
        : null
    },
    objectOf: deps.objectOf,
  })
  return {
    api: game,
    /** Where a sequence's sound of a class plays into. */
    bus: (group: SoundGroup | null) => pageMixer()?.input(group) ?? null,
    step: (dt: number) => sounds.frame(dt),
    readings: () => sounds.readings(),
    dispose: () => game.dispose(),
  }
}
