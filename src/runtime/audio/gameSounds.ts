import type {
  ActorHandle,
  GameAudio,
  PlaySoundOptions,
  SoundAttenuation,
  SoundHandle,
  Vec3,
} from '@game'
import type { Object3D } from 'trillion3d'
import type { ActorOf } from '@/model/level'
import { AUDIO_EXTENSIONS, isSoundPath } from '@/model/project'
import { Attenuation, attenuationOf, MixGroup, SoundGroup } from '@/model/sound'
import type { ScriptLog } from '../scripting'
import type { Pose } from './attenuation'
import { isFadeCurve, type FadeCurve } from './fades'
import type { Mixer } from './mixer'
import type { SoundInstance, SoundWorld } from './soundWorld'

/** The folder a sound named without one is looked for in: the project's Audio role. */
const SOUNDS_FOLDER = 'Audio'

/** A script's name for a sound: a project path, or a file name of `Audio/`. */
export function soundPathOf(sound: string): string {
  const name = sound.trim()
  return name.includes('/') ? name : `${SOUNDS_FOLDER}/${name}`
}

/** Where an engine object stands and how it is turned, in the world. */
export function poseOf(object: Object3D): Pose {
  object.updateWorldMatrix(true, false)
  const p = object.getWorldPosition()
  const q = object.getWorldQuaternion()
  return { position: [p.x, p.y, p.z], quaternion: { x: q.x, y: q.y, z: q.z, w: q.w } }
}

const finite = (value: unknown, fallback: number) =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback

const curveOf = (curve: unknown): FadeCurve => (isFadeCurve(curve) ? curve : 'linear')

/**
 * `game.sound`, `game.playSound` and `game.audio`: the run's sounds as scripts drive them — an
 * Ambient Sound actor's, a sound played at a place, attached to an actor or in 2D, and the
 * classes' volume overrides. The scene's Ambient Sounds play from the start, each as its Auto
 * Activate says.
 */
export function createGameSounds(deps: {
  world: SoundWorld
  mixer: () => Mixer | null
  log: ScriptLog
  /** The scene's Ambient Sound of that name, still in the game. */
  ambient(name: string): { actor: ActorOf<'ambientSound'>; object: Object3D } | null
  /** The engine object of an actor, by its handle or its name. */
  objectOf(actor: ActorHandle | string): Object3D | null
}) {
  const handles = new Map<SoundInstance, SoundHandle>()

  /** A script's handle on a sound; an Ambient Sound's is kept, so it is the same each time. */
  function handle(
    instance: SoundInstance,
    place: { pose: () => Pose | null; move?: (at: Vec3) => void },
    kept = false,
  ) {
    const known = handles.get(instance)
    if (known) return known
    const made: SoundHandle = {
      get name() {
        return instance.name
      },
      get sound() {
        return instance.sound
      },
      get group() {
        return instance.group
      },
      get playing() {
        return instance.playing
      },
      get volume() {
        return instance.volume
      },
      set volume(next) {
        instance.volume = finite(next, instance.volume)
      },
      get pitch() {
        return instance.pitch
      },
      set pitch(next) {
        instance.pitch = finite(next, instance.pitch)
      },
      play: startTime => instance.play(startTime === undefined ? undefined : finite(startTime, 0)),
      stop: () => instance.stop(),
      fadeIn: (seconds, level, startTime, curve) =>
        instance.fadeIn(finite(seconds, 0), finite(level, 1), finite(startTime, 0), curveOf(curve)),
      fadeOut: (seconds, level, curve) =>
        instance.fadeOut(finite(seconds, 0), finite(level, 0), curveOf(curve)),
      adjustVolume: (seconds, level, curve) =>
        instance.adjustVolume(finite(seconds, 0), finite(level, 1), curveOf(curve)),
      getPosition: () => place.pose()?.position ?? null,
      setPosition(x, y, z) {
        if (!place.move)
          return deps.log('warning', `${instance.name}.setPosition: it has no place of its own`)
        place.move([finite(x, 0), finite(y, 0), finite(z, 0)])
      },
      onFinished: listener => instance.onFinished(listener),
    }
    // A sound a script started is its own: holding every one would keep a long game's sounds
    // alive to its end.
    if (kept) handles.set(instance, made)
    return made
  }

  function attenuationFrom(given: SoundAttenuation | undefined) {
    if (given === undefined) return attenuationOf(undefined)
    const read = Attenuation.safeParse(given)
    if (read.success) return attenuationOf(read.data)
    deps.log('warning', `playSound: attenuation ignored (${read.error.issues[0]?.message ?? ''})`)
    return attenuationOf(undefined)
  }

  const groupOf = (group: unknown, from: string) => {
    if (group === undefined || group === null) return null
    const read = SoundGroup.safeParse(group)
    if (!read.success) deps.log('warning', `${from}: no sound class '${String(group)}'`)
    return read.data ?? null
  }

  const audio: GameAudio = {
    getVolume(group) {
      const read = MixGroup.safeParse(group)
      return read.success ? (deps.mixer()?.volumeOf(read.data) ?? 0) : 0
    },
    setVolume(group, volume, seconds = 1) {
      const read = MixGroup.safeParse(group)
      if (!read.success)
        return deps.log('warning', `game.audio.setVolume: no sound class '${String(group)}'`)
      deps
        .mixer()
        ?.override(read.data, Math.min(1, Math.max(0, finite(volume, 1))), finite(seconds, 1))
    },
    clearVolumes: (seconds = 1) => deps.mixer()?.clearOverrides(finite(seconds, 1)),
    stopAll: () => deps.world.stopAll(),
  }

  return {
    audio,
    sound(name: string): SoundHandle | null {
      const found = deps.ambient(name)
      if (!found) return null
      const instance = deps.world.ambientOf(found.actor.id)
      if (!instance) return null
      return handle(
        instance,
        {
          pose: () => poseOf(found.object),
          move: ([x, y, z]) => found.object.position.set(x, y, z),
        },
        true,
      )
    },
    playSound(sound: string, options: PlaySoundOptions = {}): SoundHandle {
      const path = soundPathOf(String(sound))
      if (!isSoundPath(path))
        deps.log(
          'warning',
          `playSound('${sound}'): not a sound file the browser plays (${AUDIO_EXTENSIONS.join(', ')})`,
        )
      const attached = options.attachTo === undefined ? null : deps.objectOf(options.attachTo)
      if (options.attachTo !== undefined && !attached)
        deps.log(
          'warning',
          `playSound('${sound}'): no actor ${String(typeof options.attachTo === 'string' ? options.attachTo : options.attachTo.name)} to follow`,
        )
      let point: Vec3 | null = Array.isArray(options.position)
        ? [
            finite(options.position[0], 0),
            finite(options.position[1], 0),
            finite(options.position[2], 0),
          ]
        : null
      const placed = attached !== null || point !== null
      const pose = (): Pose | null =>
        attached
          ? poseOf(attached)
          : point
            ? { position: point, quaternion: { x: 0, y: 0, z: 0, w: 1 } }
            : null
      const instance = deps.world.play({
        sound: path,
        group: groupOf(options.group, `playSound('${sound}')`),
        loop: options.loop === true,
        volume: finite(options.volume, 1),
        pitch: finite(options.pitch, 1),
        startTime: finite(options.startTime, 0),
        fadeIn: finite(options.fadeIn, 0),
        // A 2D sound when it is given no place: heard the same everywhere.
        attenuation: placed ? attenuationFrom(options.attenuation) : null,
        at: pose,
      })
      instance.play()
      return handle(instance, {
        pose,
        move: point ? at => (point = at) : undefined,
      })
    },
    dispose() {
      deps.world.dispose()
      deps.mixer()?.clearOverrides()
      handles.clear()
    },
  }
}
