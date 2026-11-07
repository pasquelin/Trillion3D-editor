import { listeners } from '@/helpers/listeners'
import type { ActorOf } from '@/model/level'
import {
  AMBIENT_ZONE_DEFAULTS,
  attenuationOf,
  type AttenuationSettings,
  type MixGroup,
  type SoundGroup,
} from '@/model/sound'
import { distanceBetween, listenerAxes, type Pose, type Vec3 } from './attenuation'
import type { FadeCurve } from './fades'
import type { Mixer } from './mixer'
import { createReverb, reverbSettingsOf, wetLevel } from './reverb'
import { createVoice, OPEN_ZONE, type Surroundings, type Voice } from './voice'

/**
 * The sounds of one world: the listener copied from the camera every frame, the scene's Ambient
 * Sounds and the sounds scripts start, each attenuated round the listener; the concurrency of the
 * sound classes; the Audio Volumes' reverb on the listener and their walls on the sounds. Shared
 * by the editor's viewport, the play mode and the exported game.
 */

export type SoundWorldDeps = {
  /** The classes; none where the page has no Web Audio — the world then plays nothing. */
  mixer: () => Mixer | null
  /** A sound file of the project, decoded. */
  load: (path: string) => Promise<AudioBuffer>
  warn: (text: string) => void
  /** Where the ears are: the camera the world is seen through. */
  listener: () => Pose | null
  /** Whether geometry stands between two points (occlusion), asked a few times a second. */
  blocked?: (from: Vec3, to: Vec3) => Promise<boolean>
}

/** What starts a sound: at a place, attached to an actor, or in 2D. */
export type SoundRequest = {
  sound: string
  group?: SoundGroup | null
  loop?: boolean
  volume?: number
  pitch?: number
  /** Seconds into the sound it starts from. */
  startTime?: number
  /** Seconds it fades in over, along `fadeCurve`. */
  fadeIn?: number
  fadeCurve?: FadeCurve
  /** Null: 2D. */
  attenuation?: AttenuationSettings | null
  /** Where it stands, read every frame; absent with an attenuation, at the listener. */
  at?: () => Pose | null
  /** The name `sound.status` and the scripts know it by. */
  name?: string
}

/** One sound of the world, whether it is still loading, playing or done. */
export type SoundInstance = ReturnType<SoundWorld['play']>
export type SoundWorld = ReturnType<typeof createSoundWorld>

/** An Audio Volume, and how to tell whether a point stands in it. */
export type VolumeEntry = { actor: ActorOf<'audioVolume'>; contains: (point: Vec3) => boolean }

/** An Ambient Sound actor and where it stands. */
export type AmbientEntry = { actor: ActorOf<'ambientSound'>; pose: () => Pose | null }

/** Seconds between two occlusion traces of one sound. */
const OCCLUSION_INTERVAL = 0.1

type Playing = {
  voice: Voice
  request: SoundRequest
  order: number
  occluded: boolean
  tracedAt: number
  tracing: boolean
}

/** What restarts an Ambient Sound when it changes: all but where it stands and what it is called. */
function ambientKey(actor: ActorOf<'ambientSound'>): string {
  const { transform: _t, name: _n, parentId: _p, tags: _tags, ...sound } = actor
  return JSON.stringify(sound)
}

function requestOfAmbient(entry: AmbientEntry): SoundRequest {
  const { actor } = entry
  return {
    sound: actor.sound,
    group: actor.group ?? null,
    loop: actor.loop ?? true,
    volume: actor.volume ?? 1,
    pitch: actor.pitch ?? 1,
    startTime: actor.startTime ?? 0,
    fadeIn: actor.fadeIn ?? 0,
    attenuation: attenuationOf(actor.attenuation),
    at: entry.pose,
    name: actor.name,
  }
}

export function createSoundWorld(deps: SoundWorldDeps) {
  /** The files that could not be played, said once each. */
  const unplayable = new Set<string>()
  const playing = new Set<Playing>()
  let order = 0
  let clock = 0
  let volumes: readonly VolumeEntry[] = []
  const reverbs = new Map<string, { key: string; wet: GainNode; convolver: ConvolverNode }>()
  const ambient = new Map<string, { key: string; instance: SoundInstance }>()
  let listenerAt: Vec3 | null = null

  /** Asked at each start: the page's cache answers at once for a file unchanged since. */
  const bufferOf = (path: string): Promise<AudioBuffer | null> =>
    deps.load(path).catch(error => {
      if (!unplayable.has(path)) deps.warn(`${path} could not be played: ${String(error)}`)
      unplayable.add(path)
      return null
    })

  const positionOf = (request: SoundRequest): Vec3 | null =>
    request.attenuation ? (request.at?.()?.position ?? listenerAt) : null

  /** The voice that gives way to a newcomer past a class's count, or `newcomer` for « none ». */
  function victimOf(
    group: MixGroup,
    newcomer: Vec3 | null,
    mixer: Mixer,
  ): Playing | 'newcomer' | null {
    const { maxCount, rule } = mixer.limitOf(group)
    if (maxCount === null) return null
    const rivals = [...playing].filter(
      one => !one.voice.ended && (group === 'master' || one.request.group === group),
    )
    if (rivals.length < maxCount) return null
    const oldest = rivals.reduce((a, b) => (b.order < a.order ? b : a))
    const farthest = rivals.reduce((a, b) => (b.voice.distance > a.voice.distance ? b : a))
    const reach = newcomer && listenerAt ? distanceBetween(newcomer, listenerAt) : 0
    switch (rule) {
      case 'preventNew':
        return 'newcomer'
      case 'stopOldest':
        return oldest
      case 'stopFarthestThenPreventNew':
        return farthest.voice.distance > reach ? farthest : 'newcomer'
      case 'stopFarthestThenOldest':
        return farthest.voice.distance > reach
          ? farthest
          : rivals.some(one => one.voice.distance !== farthest.voice.distance)
            ? 'newcomer'
            : oldest
      case 'stopQuietest':
        return rivals.reduce((a, b) => (b.voice.loudness < a.voice.loudness ? b : a))
    }
  }

  /** Whether the newcomer may start, the voices it displaces stopped. */
  function admit(group: SoundGroup | null, at: Vec3 | null, mixer: Mixer): boolean {
    const classes: MixGroup[] = group ? [group, 'master'] : ['master']
    for (const one of classes) {
      const victim = victimOf(one, at, mixer)
      if (victim === 'newcomer') return false
      victim?.voice.stop()
    }
    return true
  }

  function play(request: SoundRequest) {
    const finished = listeners()
    let state: 'idle' | 'loading' | 'playing' = 'idle'
    let entry: Playing | null = null
    /** Which start is the current one: a start overtaken while it loads gives up. */
    let attempt = 0
    let volume = request.volume ?? 1
    let pitch = request.pitch ?? 1

    /** Silent again, without a word: what a start over does first. */
    const halt = () => {
      attempt++
      const was = entry
      entry = null
      state = 'idle'
      if (was) {
        playing.delete(was)
        was.voice.stop()
      }
    }

    /** Over for good — ended, stopped, refused — and said to whoever listens. */
    const done = () => {
      const active = state !== 'idle'
      halt()
      if (active) finished.emit()
    }

    async function start(
      offset: number,
      fade: { seconds: number; level: number; curve: FadeCurve },
    ) {
      halt()
      const mine = attempt
      state = 'loading'
      const mixer = deps.mixer()
      const buffer = await bufferOf(request.sound)
      if (attempt !== mine) return
      if (!mixer || !buffer) return done()
      mixer.wake()
      if (!admit(request.group ?? null, positionOf(request), mixer)) return done()
      const voice = createVoice(
        mixer,
        {
          buffer,
          group: request.group ?? null,
          loop: request.loop ?? false,
          volume,
          pitch,
          attenuation: request.attenuation ?? null,
        },
        () => {
          if (entry?.voice === voice) done()
        },
      )
      const own: Playing = {
        voice,
        request,
        order: order++,
        occluded: false,
        tracedAt: -1,
        tracing: false,
      }
      entry = own
      playing.add(own)
      state = 'playing'
      if (fade.seconds > 0) {
        voice.setFader(0)
        voice.fade(fade.level, fade.seconds, fade.curve, 'hold')
      } else voice.setFader(fade.level)
      voice.hear(request.at?.() ?? null, listenerAt, around(own))
      voice.start(offset)
    }

    const instance = {
      get name() {
        return request.name ?? request.sound
      },
      get sound() {
        return request.sound
      },
      get group() {
        return request.group ?? null
      },
      /** Playing or about to: loaded and heard, or still loading. */
      get playing() {
        return state !== 'idle'
      },
      get volume() {
        return volume
      },
      set volume(next: number) {
        volume = Math.max(0, next)
        entry?.voice.setVolume(volume)
      },
      get pitch() {
        return pitch
      },
      set pitch(next: number) {
        pitch = Math.min(4, Math.max(0.125, next))
        entry?.voice.setPitch(pitch)
      },
      /** From `startTime` seconds in, fading in as asked; a sound already playing starts over. */
      play(startTime = request.startTime ?? 0) {
        const seconds = request.fadeIn ?? 0
        void start(startTime, { seconds, level: 1, curve: request.fadeCurve ?? 'linear' })
      },
      fadeIn(seconds: number, level = 1, startTime = 0, curve: FadeCurve = 'linear') {
        void start(startTime, { seconds: Math.max(0, seconds), level, curve })
      },
      /** Down to `level` over `seconds`, then stopped: a fade out is a delayed stop. */
      fadeOut(seconds: number, level = 0, curve: FadeCurve = 'linear') {
        if (state === 'loading') return done()
        entry?.voice.fade(Math.max(0, level), Math.max(0, seconds), curve, 'stop')
      },
      /** The fader to `level` over `seconds`, playing on. */
      adjustVolume(seconds: number, level: number, curve: FadeCurve = 'linear') {
        entry?.voice.fade(Math.max(0, level), Math.max(0, seconds), curve, 'hold')
      },
      stop: done,
      /** Called each time it ends on its own or is stopped; the result stops listening. */
      onFinished: finished.on,
    }
    return instance
  }

  /** The Audio Volume holding a point, the highest priority first. */
  const volumeAt = (point: Vec3 | null): VolumeEntry | null => {
    if (!point) return null
    let best: VolumeEntry | null = null
    for (const one of volumes) {
      if (one.actor.enabled === false || !one.contains(point)) continue
      if (!best || (one.actor.priority ?? 0) > (best.actor.priority ?? 0)) best = one
    }
    return best
  }

  /**
   * The walls between the sound and the listener, as the Audio Volumes' ambient zones set them;
   * `ear` the volume the listener stands in, found once a frame for every sound.
   */
  function around(entry: Playing, ear = volumeAt(listenerAt)): Surroundings {
    const at = positionOf(entry.request)
    const mouth = volumeAt(at)
    let zone = OPEN_ZONE
    if (at && ear && ear !== mouth) {
      const settings = { ...AMBIENT_ZONE_DEFAULTS, ...ear.actor.ambientZone }
      zone = {
        volume: settings.exteriorVolume,
        volumeTime: settings.exteriorTime,
        cutoff: settings.exteriorLPF,
        cutoffTime: settings.exteriorLPFTime,
      }
    } else if (at && mouth && ear !== mouth) {
      const settings = { ...AMBIENT_ZONE_DEFAULTS, ...mouth.actor.ambientZone }
      zone = {
        volume: settings.interiorVolume,
        volumeTime: settings.interiorTime,
        cutoff: settings.interiorLPF,
        cutoffTime: settings.interiorLPFTime,
      }
    }
    return { occluded: entry.occluded, zone }
  }

  function trace(entry: Playing, at: Vec3) {
    if (!deps.blocked || !listenerAt || entry.tracing) return
    if (clock - entry.tracedAt < OCCLUSION_INTERVAL) return
    entry.tracing = true
    entry.tracedAt = clock
    deps
      .blocked(listenerAt, at)
      .then(blocked => (entry.occluded = blocked))
      .catch(() => (entry.occluded = false))
      .finally(() => (entry.tracing = false))
  }

  /** The reverb of the volume the listener stands in heard, every other one faded out. */
  function hearRooms(mixer: Mixer, ear: VolumeEntry | null) {
    const now = mixer.context.currentTime
    for (const one of volumes) {
      const settings = reverbSettingsOf(one.actor.reverb)
      const key = JSON.stringify(settings)
      let room = reverbs.get(one.actor.id)
      if (room && room.key !== key) {
        room.convolver.disconnect()
        room.wet.disconnect()
        room = undefined
      }
      if (!room && one === ear && settings.apply) {
        const convolver = createReverb(mixer.context, settings)
        const wet = mixer.context.createGain()
        wet.gain.value = 0
        mixer.reverbBus.connect(convolver).connect(wet).connect(mixer.output)
        room = { key, wet, convolver }
        reverbs.set(one.actor.id, room)
      }
      const level = one === ear && one.actor.enabled !== false ? wetLevel(settings) : 0
      room?.wet.gain.setTargetAtTime(level, now, Math.max(0.01, settings.fadeTime / 3))
    }
  }

  function stopAll() {
    for (const held of ambient.values()) held.instance.stop()
    ambient.clear()
    for (const one of [...playing]) one.voice.stop()
    playing.clear()
  }

  return {
    play,
    /** The scene's Ambient Sounds: each plays as its Auto Activate says, restarted when edited. */
    syncAmbient(entries: readonly AmbientEntry[]) {
      const kept = new Set<string>()
      for (const entry of entries) {
        kept.add(entry.actor.id)
        const key = ambientKey(entry.actor)
        const held = ambient.get(entry.actor.id)
        if (held?.key === key) continue
        held?.instance.stop()
        const instance = play(requestOfAmbient(entry))
        ambient.set(entry.actor.id, { key, instance })
        if (entry.actor.sound && entry.actor.autoActivate !== false) instance.play()
      }
      for (const [id, held] of ambient)
        if (!kept.has(id)) {
          held.instance.stop()
          ambient.delete(id)
        }
    },
    /** An Ambient Sound of the scene by its actor id, playing or not. */
    ambientOf: (id: string) => ambient.get(id)?.instance ?? null,
    /**
     * A sound file written again: the Ambient Sounds playing it stop, to start over on its new
     * bytes at the next `syncAmbient`. Answers whether any did.
     */
    soundChanged(path: string): boolean {
      let any = false
      for (const [id, held] of ambient)
        if (held.instance.sound === path) {
          held.instance.stop()
          ambient.delete(id)
          any = true
        }
      return any
    },
    syncVolumes(entries: readonly VolumeEntry[]) {
      volumes = entries
      const kept = new Set(entries.map(one => one.actor.id))
      for (const [id, room] of reverbs)
        if (!kept.has(id)) {
          room.convolver.disconnect()
          room.wet.disconnect()
          reverbs.delete(id)
        }
    },
    /** The listener on the camera, every sound heard from it: one call a frame. */
    frame(dt: number) {
      clock += dt
      const mixer = deps.mixer()
      const ear = deps.listener()
      listenerAt = ear?.position ?? null
      if (!mixer) return
      if (ear) placeListener(mixer.context.listener, ear, mixer.context.currentTime)
      const room = volumeAt(listenerAt)
      for (const entry of playing) {
        const { request } = entry
        // A sound with an attenuation and no place of its own stands at the listener.
        const at = request.attenuation
          ? (request.at?.() ?? (listenerAt ? { position: listenerAt, quaternion: IDENTITY } : null))
          : null
        if (at && request.attenuation?.occlusion) trace(entry, at.position)
        entry.voice.hear(at, listenerAt, around(entry, room))
      }
      hearRooms(mixer, room)
    },
    /** What plays now, for `sound.status`. */
    readings: () =>
      [...playing].map(one => ({
        name: one.request.name ?? one.request.sound,
        sound: one.request.sound,
        group: one.request.group ?? null,
        occluded: one.occluded,
        ...one.voice.reading(),
      })),
    /** The Audio Volumes' rooms made so far, and how loud each plays now. */
    rooms: () => [...reverbs].map(([volume, room]) => ({ volume, wet: room.wet.gain.value })),
    get listener() {
      return listenerAt
    },
    /** Silence: every sound stopped, the Ambient Sounds forgotten. */
    stopAll,
    dispose() {
      stopAll()
      for (const room of reverbs.values()) {
        room.convolver.disconnect()
        room.wet.disconnect()
      }
      reverbs.clear()
    },
  }
}

const IDENTITY = { x: 0, y: 0, z: 0, w: 1 }

const GLIDE = 0.03

/** The ears where the camera is, facing where it looks (Web Audio's listener, or its older API). */
function placeListener(listener: AudioListener, pose: Pose, now: number) {
  const { forward, up } = listenerAxes(pose.quaternion)
  const [x, y, z] = pose.position
  if (listener.positionX) {
    listener.positionX.setTargetAtTime(x, now, GLIDE)
    listener.positionY.setTargetAtTime(y, now, GLIDE)
    listener.positionZ.setTargetAtTime(z, now, GLIDE)
    listener.forwardX.setTargetAtTime(forward[0], now, GLIDE)
    listener.forwardY.setTargetAtTime(forward[1], now, GLIDE)
    listener.forwardZ.setTargetAtTime(forward[2], now, GLIDE)
    listener.upX.setTargetAtTime(up[0], now, GLIDE)
    listener.upY.setTargetAtTime(up[1], now, GLIDE)
    listener.upZ.setTargetAtTime(up[2], now, GLIDE)
    return
  }
  listener.setPosition(x, y, z)
  listener.setOrientation(...forward, ...up)
}
