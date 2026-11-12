import type { ActorHandle } from '@game'
import type { Object3D, World } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import type { Actor, ActorOf } from '@/model/level'
import type { ProjectAudio, SoundGroup } from '@/model/sound'
import type { AssetSource } from '../build'
import type { ScriptLog } from '../scripting'
import { createGameSounds } from './gameSounds'
import { soundLoader } from './pageContext'
import { pageMixer, setPageAudio } from './pageMixer'
import { createSoundWorld } from './soundWorld'
import { ambientEntries, drawnBetween, earsFor, hearingFor, volumeEntries } from './worldEars'

/** An actor of the run, as the session holds it. */
type Held = { actor: Actor; object: Object3D; alive: boolean }

/**
 * A run's sounds: the project's sound classes applied, the scene's Ambient Sounds playing from the
 * start, the Audio Volumes round the listener (the engine's, else the camera), and what
 * `game.audio`, `game.sound` and `game.playSound` hand the scripts, paced and levelled by the
 * world's listener and clock. The page's one mixer serves the editor's play mode and an exported
 * game alike.
 */
export function createSessionSounds(deps: {
  engine: Engine
  world: World
  assets: AssetSource
  log: ScriptLog
  audio: ProjectAudio | undefined
  actors: () => Iterable<Held>
  /** The objects that are an actor's own, kept up to date as actors spawn and are destroyed. */
  actorObjects: ReadonlySet<Object3D>
  /** The object the player is now (`PlayerRig.pawn`). */
  pawn(): Object3D | null
  objectOf(actor: ActorHandle | string): Object3D | null
}) {
  const { engine, world, assets, log } = deps
  setPageAudio(deps.audio)
  const alive = () => [...deps.actors()].filter(held => held.alive)
  // The ray passes by the sound's own actor and the ears' (the pawn, whole): read once a frame.
  const ears = earsFor(world, { actors: deps.actorObjects, pawn: deps.pawn })
  const sounds = createSoundWorld({
    mixer: pageMixer,
    load: soundLoader(assets),
    warn: text => log('warning', text),
    listener: ears.pose,
    beforeFrame: ears.refresh,
    blocked: drawnBetween(engine, world, ears.skip),
    hearing: hearingFor(world),
  })
  sounds.syncAmbient(ambientEntries(alive()))
  sounds.syncVolumes(volumeEntries(engine, alive()))
  const game = createGameSounds({
    world: sounds,
    mixer: pageMixer,
    log,
    ambient: name => {
      const found = alive().find(
        (held): held is Held & { actor: ActorOf<'ambientSound'> } =>
          held.actor.name === name && held.actor.kind === 'ambientSound',
      )
      return found ? { actor: found.actor, object: found.object } : null
    },
    objectOf: deps.objectOf,
  })
  return {
    api: game,
    /** Where a sequence's sound of a class plays into. */
    bus: (group: SoundGroup | null) => pageMixer()?.input(group) ?? null,
    step: () => sounds.frame(),
    readings: () => sounds.readings(),
    dispose: () => game.dispose(),
  }
}
