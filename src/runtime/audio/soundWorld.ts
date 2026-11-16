import type { Object3D } from 'trillion3d'
import { listeners } from '@/helpers/listeners'
import type { ActorOf } from '@/model/level'
import {
  AMBIENT_ZONE_DEFAULTS,
  attenuationOf,
  type AttenuationSettings,
  type MixGroup,
  type SoundGroup,
} from '@/model/sound'
import {
  AT_THE_LISTENER,
  distanceBetween,
  IDENTITY,
  listenerAxes,
  type Pose,
  type Vec3,
} from './attenuation'
import type { FadeCurve } from './fades'
import { aim, easeOver, GLIDE, type Mixer } from './mixer'
import { createReverb, reverbSettingsOf, wetLevel } from './reverb'
import { createVoice, OPEN_ZONE, type Surroundings, type Voice, type VoiceHearing } from './voice'

/**
 * The sounds of one world: the listener on the engine's (`world.listener`) every frame, the
 * scene's Ambient Sounds and the sounds scripts start, each attenuated round the listener, paced
 * and levelled by the world's listener; the concurrency of the sound classes; the Audio Volumes'
 * reverb on the listener and their walls on the sounds. Shared by the editor's viewport, the play
 * mode and the exported game.
 */

export type SoundWorldDeps = {
  /** The classes; none where the page has no Web Audio — the world then plays nothing. */
  mixer: () => Mixer | null
  /** A sound file of the project, decoded. */
  load: (path: string) => Promise<AudioBuffer>
  warn: (text: string) => void
  /** Where the ears are: the engine's listener (its node, else the camera the world is seen
   *  through). */
  listener: () => Pose | null
  /** Whether geometry stands between two points (occlusion), asked of the sounds that want it
   *  within the listener's budget a frame; `owner` is the node the sound hangs on, if any. */
  blocked?: (from: Vec3, to: Vec3, owner?: Object3D) => Promise<boolean>
  /** What the world's listener asks of its sounds, read every frame. */
  hearing: () => Hearing
  /** Called first in each `frame`: what the other dependencies read once a frame is made ready. */
  beforeFrame?: () => void
}

/** The world listener's pace and level for the sounds, and how many occlusion traces it allows
 *  a frame. */
export type Hearing = VoiceHearing & { traces: number }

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
  /** An interface sound: it plays at real time, whatever the world's pace. */
  ui?: boolean
  /** The node it hangs on, which never occludes it (`blocked`). */
  owner?: Object3D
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
export type VolumeEntry = {
  actor: ActorOf<'audioVolume'>
  contains: (point: Vec3) => boolean
  /** Called once a frame, before any `contains`: the volume's place is read then, not per sound. */
  refresh?: () => void
}

/** An Ambient Sound actor and where it stands. */
export type AmbientEntry = {
  actor: ActorOf<'ambientSound'>
  pose: () => Pose | null
  /** The node it hangs on, which never occludes it. */
  object?: Object3D
}

/** Seconds, in real time, before a sound's occlusion is asked again. */
const OCCLUSION_INTERVAL = 0.1

type Playing = {
  voice: Voice
  request: SoundRequest
  order: number
  occluded: boolean
  /** Where it stands at this frame; none for a 2D sound. */
  at: Pose | null
  tracedAt: number
  tracing: boolean
}

/** The real time in seconds: it runs while a game is paused, the audio clock does not. */
const now = () => performance.now() / 1000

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
    ...(entry.object && { owner: entry.object }),
  }
}

/** A copy of what the listener asks, which its source rewrites at each read. */
const pulled = ({ pace, volume }: Hearing): VoiceHearing => ({ pace, volume })

export function createSoundWorld(deps: SoundWorldDeps) {
  /** The files that could not be played, said once each. */
  const unplayable = new Set<string>()
  const playing = new Set<Playing>()
  let order = 0
  /** What the sounds were last paced and levelled by (`deps.hearing`). */
  let hearing: VoiceHearing = pulled(deps.hearing())
  let volumes: readonly VolumeEntry[] = []
  /** Each Audio Volume's reverb: its settings and the key that tells a change (worked out when
   *  its actor changes, not at every frame), and the room built from them once the listener
   *  stands in it. */
  type Reverb = {
    source: unknown
    settings: ReturnType<typeof reverbSettingsOf>
    key: string
    room: { wet: GainNode; convolver: ConvolverNode; bus: AudioNode } | null
  }
  const reverbs = new Map<string, Reverb>()
  const dropRoom = (held: Reverb | undefined) => {
    // The bus's edge to the convolver too: left, every dropped room would stay fed.
    held?.room?.bus.disconnect(held.room.convolver)
    held?.room?.convolver.disconnect()
    held?.room?.wet.disconnect()
    if (held) held.room = null
  }
  const ambient = new Map<string, { key: string; instance: SoundInstance; request: SoundRequest }>()
  let listenerAt: Vec3 | null = null
  /** The place of a sound that has none of its own, reused: it is the listener's. */
  const atListener: Pose = { position: [0, 0, 0], quaternion: IDENTITY }

  /** Asked at each start: the page's cache answers at once for a file unchanged since. */
  const bufferOf = (path: string): Promise<AudioBuffer | null> =>
    deps.load(path).catch(error => {
      if (!unplayable.has(path)) deps.warn(`${path} could not be played: ${String(error)}`)
      unplayable.add(path)
      return null
    })

  /** Where a sound stands: its own place, else the listener's when it has an attenuation; none
   *  for a 2D sound. */
  const placeOf = (request: SoundRequest): Pose | null =>
    request.attenuation ? (request.at?.() ?? (listenerAt ? atListener : null)) : null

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
    /**
     * Ended for want of sound — stopped as the world's sound went off (`soundGone`), or started
     * while it was off —, not by its end nor by an ask: an Ambient Sound so ended plays again once
     * the sound is back (`soundBack`).
     */
    let waiting = false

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
      waiting = false
      const mine = attempt
      state = 'loading'
      // A world that makes no sound — the project switching the audio off (`worldAudio`), a page
      // with no Web Audio — decodes nothing: the sound ends as it starts.
      const buffer = await (deps.mixer() ? bufferOf(request.sound) : null)
      if (attempt !== mine) return
      // Read again: the sound may have gone off while the file decoded.
      const mixer = deps.mixer()
      if (!mixer) {
        waiting = true
        return done()
      }
      if (!buffer) return done()
      mixer.wake()
      const place = placeOf(request)
      if (!admit(request.group ?? null, place?.position ?? null, mixer)) return done()
      const voice = createVoice(
        mixer,
        {
          buffer,
          group: request.group ?? null,
          loop: request.loop ?? false,
          volume,
          pitch,
          hearing,
          ui: request.ui ?? false,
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
        at: place,
        tracedAt: -OCCLUSION_INTERVAL,
        tracing: false,
      }
      entry = own
      playing.add(own)
      state = 'playing'
      if (fade.seconds > 0) {
        voice.setFader(0)
        voice.fade(fade.level, fade.seconds, fade.curve, 'hold')
      } else voice.setFader(fade.level)
      if (!fresh) readVolumes()
      voice.hear(place, listenerAt, around(own))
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
        waiting = false
        if (state === 'loading') return done()
        entry?.voice.fade(Math.max(0, level), Math.max(0, seconds), curve, 'stop')
      },
      /** The fader to `level` over `seconds`, playing on. */
      adjustVolume(seconds: number, level: number, curve: FadeCurve = 'linear') {
        entry?.voice.fade(Math.max(0, level), Math.max(0, seconds), curve, 'hold')
      },
      stop() {
        waiting = false
        done()
      },
      /** Called each time it ends on its own or is stopped; the result stops listening. */
      onFinished: finished.on,
      /** Ended for want of sound, to play again once it is back (`waiting`). */
      get waiting() {
        return waiting
      },
      /** Stopped as the world's sound goes off: its end told, waiting for the sound's return. */
      mute() {
        if (state === 'idle') return
        waiting = true
        done()
      },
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
    const at = entry.at?.position ?? null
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

  /** How many occlusion traces the listener allows a frame, as of the last frame. */
  let budget = 0
  /** Whether the Audio Volumes' places were read since they were given: a frame reads them, and
   *  a sound that starts before any frame reads them once (`readVolumes`). */
  let fresh = false
  const readVolumes = () => {
    for (const one of volumes) one.refresh?.()
    fresh = true
  }
  /** A sound that has a place of its own and an occlusion to trace. */
  type Located = Playing & { at: Pose }
  /** The sounds that ask a trace this frame, reused. */
  const asking: Located[] = []

  /** Whether the sound wants a trace now: it has an occlusion and a place of its own (one at the
   *  listener has nothing between), none is under way, and its interval has passed. */
  const traceable = (entry: Playing): entry is Located =>
    entry.at !== null &&
    listenerAt !== null &&
    entry.request.attenuation?.occlusion === true &&
    distanceBetween(entry.at.position, listenerAt) >= AT_THE_LISTENER
  /** Whether a traceable sound is due: none under way, and its interval has passed. */
  const due = (entry: Playing, at: number) =>
    !entry.tracing && at - entry.tracedAt >= OCCLUSION_INTERVAL

  /** Asks whether geometry blocks the line from the listener to the sound, at `real` time. */
  function trace(
    entry: Located,
    blocked: NonNullable<SoundWorldDeps['blocked']>,
    from: Vec3,
    real: number,
  ) {
    entry.tracing = true
    entry.tracedAt = real
    // Copies: the ears' place and the sound's pose are rewritten each frame, and a `blocked` may
    // read them after an await.
    blocked([...from], [...entry.at.position], entry.request.owner)
      // An answer that lands once the sound can no longer be traced, or the listener allows
      // none, is not true. A trace that fails is no answer: what was known stands.
      .then(isBlocked => (entry.occluded = isBlocked && traceable(entry) && budget > 0))
      .catch(() => undefined)
      .finally(() => (entry.tracing = false))
  }

  function reverbOf(actor: ActorOf<'audioVolume'>): Reverb {
    const known = reverbs.get(actor.id)
    // An actor with no reverb has `undefined` for a source, as a miss has no entry: told apart.
    if (known && known.source === actor.reverb) return known
    const settings = reverbSettingsOf(actor.reverb)
    const key = JSON.stringify(settings)
    if (known && known.key === key) {
      known.source = actor.reverb
      return known
    }
    dropRoom(known)
    const made: Reverb = { source: actor.reverb, settings, key, room: null }
    reverbs.set(actor.id, made)
    return made
  }

  /** The reverb of the volume the listener stands in heard, every other one faded out. */
  function hearRooms(mixer: Mixer, ear: VolumeEntry | null) {
    const audioNow = mixer.context.currentTime
    for (const one of volumes) {
      const held = reverbOf(one.actor)
      const { settings } = held
      if (!held.room && one === ear && settings.apply) {
        const convolver = createReverb(mixer.context, settings)
        const wet = mixer.context.createGain()
        wet.gain.value = 0
        mixer.reverbBus.connect(convolver).connect(wet).connect(mixer.output)
        held.room = { wet, convolver, bus: mixer.reverbBus }
      }
      const level = one === ear && one.actor.enabled !== false ? wetLevel(settings) : 0
      if (held.room) aim(held.room.wet.gain, level, audioNow, easeOver(settings.fadeTime, 0.01))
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
        if (held?.key === key) {
          // Its node rebuilt with the same sound (a reparent): the sound follows the new one, and
          // its owner is the new one, without starting over.
          if (held.request.owner !== entry.object) {
            held.request.at = entry.pose
            held.request.owner = entry.object
          }
          continue
        }
        held?.instance.stop()
        const request = requestOfAmbient(entry)
        const instance = play(request)
        ambient.set(entry.actor.id, { key, instance, request })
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
      fresh = false
      const kept = new Set(entries.map(one => one.actor.id))
      for (const [id, held] of reverbs) {
        if (kept.has(id)) continue
        dropRoom(held)
        reverbs.delete(id)
      }
    },
    /**
     * The listener's ears on the engine's (`listener`: its node, else the camera), every sound
     * heard from it, paced and levelled by the world's listener, a few occlusion traces asked:
     * one call a frame.
     */
    frame() {
      deps.beforeFrame?.()
      const mixer = deps.mixer()
      const ear = deps.listener()
      listenerAt = ear?.position ?? null
      if (listenerAt) atListener.position = listenerAt
      if (!mixer) return
      const audioTime = mixer.context.currentTime
      if (ear) placeListener(mixer.context.listener, ear, audioTime)
      const heard = deps.hearing()
      if (heard.pace !== hearing.pace || heard.volume !== hearing.volume) {
        hearing = pulled(heard)
        for (const one of playing) one.voice.setHearing(hearing)
      }
      readVolumes()
      const room = volumeAt(listenerAt)
      // A listener that allows no trace has none to be behind a wall of.
      budget = Math.max(0, Math.floor(heard.traces))
      const { blocked } = deps
      const real = now()
      asking.length = 0
      // One walk: each sound's place, its occlusion cleared if it can no longer be traced, and
      // the ones that ask a trace now.
      for (const entry of playing) {
        entry.at = placeOf(entry.request)
        if (!traceable(entry) || budget === 0) entry.occluded = false
        else if (blocked && due(entry, real)) asking.push(entry)
      }
      if (blocked && listenerAt && asking.length > 0) {
        // The listener's budget a frame: the longest waiting first, so sounds that start together
        // are traced over a few frames and none waits for ever.
        if (asking.length > budget) {
          asking.sort((a, b) => a.tracedAt - b.tracedAt)
          asking.length = budget
        }
        for (const entry of asking) trace(entry, blocked, listenerAt, real)
      }
      for (const entry of playing) entry.voice.hear(entry.at, listenerAt, around(entry, room))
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
    rooms: () =>
      [...reverbs].flatMap(([volume, held]) =>
        held.room ? [{ volume, wet: held.room.wet.gain.value }] : [],
      ),
    get listener() {
      return listenerAt
    },
    /** Silence: every sound stopped, the Ambient Sounds forgotten. */
    stopAll,
    /**
     * The world's sound gone (the audio switched off, `WorldAudio.onSwitch`): none kept suspended —
     * every sound stopped, its end told —, the Ambient Sounds kept, those that played waiting for
     * the sound to come back (`soundBack`).
     */
    soundGone() {
      for (const held of ambient.values()) held.instance.mute()
      for (const one of [...playing]) one.voice.stop()
    },
    /**
     * The world's sound back: each Ambient Sound its absence stopped, or kept from starting, plays
     * again as the scene starts it — one a script stopped meanwhile stays stopped.
     */
    soundBack() {
      for (const held of ambient.values()) if (held.instance.waiting) held.instance.play()
    },
    dispose() {
      stopAll()
      for (const held of reverbs.values()) dropRoom(held)
      reverbs.clear()
    },
  }
}

/** The ears where the camera is, facing where it looks (Web Audio's listener, or its older API). */
function placeListener(listener: AudioListener, pose: Pose, now: number) {
  const { forward, up } = listenerAxes(pose.quaternion)
  const [x, y, z] = pose.position
  if (listener.positionX) {
    aim(listener.positionX, x, now, GLIDE)
    aim(listener.positionY, y, now, GLIDE)
    aim(listener.positionZ, z, now, GLIDE)
    aim(listener.forwardX, forward[0], now, GLIDE)
    aim(listener.forwardY, forward[1], now, GLIDE)
    aim(listener.forwardZ, forward[2], now, GLIDE)
    aim(listener.upX, up[0], now, GLIDE)
    aim(listener.upY, up[1], now, GLIDE)
    aim(listener.upZ, up[2], now, GLIDE)
    return
  }
  listener.setPosition(x, y, z)
  listener.setOrientation(...forward, ...up)
}
