import type { ActorHandle } from '@game'
import type { Object3D, World } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import type { Actor, ActorOf } from '@/model/level'
import type { ProjectAudio } from '@/model/sound'
import type { AssetSource } from '../build'
import type { ScriptLog } from '../scripting'
import { createGameSounds } from './gameSounds'
import { soundLoader } from './pageContext'
import { madePageMixer, setPageAudio } from './pageMixer'
import { createSoundWorld } from './soundWorld'
import type { WorldAudio } from './worldAudio'
import { ambientEntries, drawnBetween, earsFor, hearingFor, volumeEntries } from './worldEars'

/** An actor of the run, as the session holds it. */
type Held = { actor: Actor; object: Object3D; alive: boolean }

/**
 * A run's sounds: the project's sound classes applied, the scene's Ambient Sounds playing from the
 * start, the Audio Volumes round the listener (the engine's, else the camera), and what
 * `game.audio`, `game.sound` and `game.playSound` hand the scripts, paced and levelled by the
 * world's listener and clock. The page's one mixer serves the editor's play mode and an exported
 * game alike, as the game's `sound` reaches it: none while the project switches the audio off, when
 * the run makes no sound, decodes none, and a script's call is silent. Switched off during the run,
 * its sounds stop, their end told; back on, its Ambient Sounds play again and a script's volumes
 * are set again (`WorldAudio.onSwitch`). Its end lets go of a script's volumes on the page's
 * mixer, if one was made, whatever the module says.
 */
export function createSessionSounds(deps: {
  engine: Engine
  world: World
  assets: AssetSource
  log: ScriptLog
  audio: ProjectAudio | undefined
  /** The page's sound as the game reaches it (`worldAudio`). */
  sound: WorldAudio
  actors: () => Iterable<Held>
  /** The objects that are an actor's own, kept up to date as actors spawn and are destroyed. */
  actorObjects: ReadonlySet<Object3D>
  /** The object the player is now (`PlayerRig.avatar`). */
  avatar(): Object3D | null
  objectOf(actor: ActorHandle | string): Object3D | null
}) {
  const { engine, world, assets, log } = deps
  setPageAudio(deps.audio)
  const alive = () => [...deps.actors()].filter(held => held.alive)
  // The ray passes by the sound's own actor and the ears' (the avatar, whole): read once a frame.
  const ears = earsFor(world, { actors: deps.actorObjects, avatar: deps.avatar })
  const sounds = createSoundWorld({
    mixer: deps.sound.mixer,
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
    mixer: deps.sound.mixer,
    madeMixer: madePageMixer,
    settings: deps.audio,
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
  const offSwitch = deps.sound.onSwitch(on => {
    if (!on) return sounds.soundGone()
    game.soundBack()
    sounds.soundBack()
  })
  return {
    api: game,
    /** Where a sequence's sound of a class plays into. */
    bus: deps.sound.input,
    step: () => sounds.frame(),
    readings: () => sounds.readings(),
    dispose: () => {
      offSwitch()
      game.dispose()
    },
  }
}
