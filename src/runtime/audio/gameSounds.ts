import { DEFAULT_ROLE_PATHS } from '@shared/domain/folderRole'
import { oneOf } from '@shared/guards'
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
import {
  Attenuation,
  attenuationOf,
  groupSettingsOf,
  MixGroup,
  SoundGroup,
  type ProjectAudio,
} from '@/model/sound'
import type { ScriptLog } from '../scripting'
import { blankPose, IDENTITY, type Pose } from './attenuation'
import { FadeCurve } from './fades'
import type { Mixer } from './mixer'
import type { SoundInstance, SoundWorld } from './soundWorld'

/** The folder a sound named without one is looked for in: the project's Audio role. */
const SOUNDS_FOLDER = DEFAULT_ROLE_PATHS.audio

/** A script's name for a sound: a project path, or a file name of `Audio/`. */
export function soundPathOf(sound: string): string {
  const name = sound.trim()
  return name.includes('/') ? name : `${SOUNDS_FOLDER}/${name}`
}

/** The scratch vectors the engine writes a world position and turn into, made by its first
 *  answers and kept: reading a pose again allocates nothing. One holder per reader. */
export type PoseScratch = {
  at?: ReturnType<Object3D['getWorldPosition']>
  turn?: ReturnType<Object3D['getWorldQuaternion']>
}

/** Writes where an engine object stands and how it is turned, in the world, into `pose`. */
export function poseInto(object: Object3D, pose: Pose, scratch: PoseScratch = {}): Pose {
  object.updateWorldMatrix(true, false)
  const at = object.getWorldPosition(scratch.at)
  const turn = object.getWorldQuaternion(scratch.turn)
  scratch.at = at
  scratch.turn = turn
  pose.position[0] = at.x
  pose.position[1] = at.y
  pose.position[2] = at.z
  pose.quaternion.x = turn.x
  pose.quaternion.y = turn.y
  pose.quaternion.z = turn.z
  pose.quaternion.w = turn.w
  return pose
}

/**
 * Where an engine object stands, read again at each call into one pose of its own: a sound that
 * follows a node allocates nothing per frame. A node a script destroyed refuses to be read: the
 * sound keeps the last place it was heard at, and the frame goes on.
 */
export function followPose(object: Object3D): () => Pose {
  const pose = blankPose()
  const scratch: PoseScratch = {}
  return () => {
    try {
      return poseInto(object, pose, scratch)
    } catch {
      return pose
    }
  }
}

const finite = (value: unknown, fallback: number) =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback

const curveOf = (curve: unknown): FadeCurve => oneOf(FadeCurve.options, curve, 'linear')

/**
 * `game.sound`, `game.playSound` and `game.audio`: the run's sounds as scripts drive them — an
 * Ambient Sound actor's, a sound played at a place, attached to an actor or in 2D, and the
 * classes' volume overrides. The scene's Ambient Sounds play from the start, each as its Auto
 * Activate says. A script's volumes are its own, kept while there are no classes to set them on
 * (the audio switched off) and set on them once there are (`soundBack`).
 */
export function createGameSounds(deps: {
  world: SoundWorld
  /** The classes the world plays through now; none while its sound is off (`worldAudio`). */
  mixer: () => Mixer | null
  /**
   * The classes a script's volumes were set on, if ever made, read without making them: what a
   * clear and the game's end let go of, whatever the project says of the audio. Absent, `mixer`.
   */
  madeMixer?: () => Mixer | null
  /** Project Settings › Audio: a class's volume, read while there are no classes. */
  settings?: ProjectAudio
  log: ScriptLog
  /** The scene's Ambient Sound of that name, still in the game. */
  ambient(name: string): { actor: ActorOf<'ambientSound'>; object: Object3D } | null
  /** The engine object of an actor, by its handle or its name. */
  objectOf(actor: ActorHandle | string): Object3D | null
}) {
  const handles = new Map<SoundInstance, SoundHandle>()
  /** The script's volumes over the project's, by class: set on the classes again once back. */
  const overrides = new Map<MixGroup, number>()
  const madeMixer = deps.madeMixer ?? deps.mixer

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
      getPosition: () => {
        // Copied: the pose is one the sound rewrites each frame.
        const at = place.pose()?.position
        return at ? [...at] : null
      },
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
      if (!read.success) return 0
      const mixer = deps.mixer()
      if (mixer) return mixer.volumeOf(read.data)
      // No classes now (the audio off): the project's volume, the script's over it.
      return groupSettingsOf(deps.settings, read.data).volume * (overrides.get(read.data) ?? 1)
    },
    setVolume(group, volume, seconds = 1) {
      const read = MixGroup.safeParse(group)
      if (!read.success)
        return deps.log('warning', `game.audio.setVolume: no sound class '${String(group)}'`)
      const level = Math.min(1, Math.max(0, finite(volume, 1)))
      overrides.set(read.data, level)
      deps.mixer()?.override(read.data, level, finite(seconds, 1))
    },
    clearVolumes: (seconds = 1) => {
      overrides.clear()
      madeMixer()?.clearOverrides(finite(seconds, 1))
    },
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
          pose: followPose(found.object),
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
      const { position } = options
      // A point sound's one pose, moved in place by `setPosition`.
      const there: Pose | null = Array.isArray(position)
        ? {
            position: [finite(position[0], 0), finite(position[1], 0), finite(position[2], 0)],
            quaternion: IDENTITY,
          }
        : null
      const placed = attached !== null || there !== null
      const followed = attached ? followPose(attached) : null
      const pose = (): Pose | null => (followed ? followed() : there)
      const instance = deps.world.play({
        sound: path,
        group: groupOf(options.group, `playSound('${sound}')`),
        loop: options.loop === true,
        volume: finite(options.volume, 1),
        pitch: finite(options.pitch, 1),
        ui: options.ui === true,
        ...(attached && { owner: attached }),
        startTime: finite(options.startTime, 0),
        fadeIn: finite(options.fadeIn, 0),
        // A 2D sound when it is given no place: heard the same everywhere.
        attenuation: placed ? attenuationFrom(options.attenuation) : null,
        at: pose,
      })
      instance.play()
      return handle(instance, {
        pose,
        move: there ? at => (there.position = at) : undefined,
      })
    },
    /** The world's sound back: the script's volumes on the classes again, at once. */
    soundBack() {
      const mixer = deps.mixer()
      if (mixer) for (const [group, level] of overrides) mixer.override(group, level, 0)
    },
    /** The run over: its sounds stopped, its volumes let go of on the classes, if ever made. */
    dispose() {
      deps.world.dispose()
      madeMixer()?.clearOverrides()
      overrides.clear()
      handles.clear()
    },
  }
}
