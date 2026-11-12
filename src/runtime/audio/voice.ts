import type { AttenuationSettings, SoundGroup } from '@/model/sound'
import { airCutoff, attenuationGain, OPEN_FILTER, type Pose, type Vec3 } from './attenuation'
import { fadeAt, fadeSamples, type FadeCurve } from './fades'
import { aim, easeOver, GLIDE, rampTo, type Mixer } from './mixer'

/**
 * One sound playing: its buffer, looped or not, through its fader (fades), its volume and pitch
 * multipliers, a low-pass filter (air absorption, occlusion, the Audio Volume's walls), a panner
 * placing it round the listener when it is spatialized, and its attenuation, into its sound class;
 * a send to the reverb when its attenuation allows one.
 */
export type VoiceSpec = {
  buffer: AudioBuffer
  group: SoundGroup | null
  loop: boolean
  volume: number
  pitch: number
  /** What the world's listener asks of every sound (`world.listener`, the clock's dilation). */
  hearing: VoiceHearing
  /** An interface sound: it keeps real time, whatever the world's pace. */
  ui: boolean
  /** Null: a 2D sound, heard the same wherever the listener stands. */
  attenuation: AttenuationSettings | null
}

/** The pace of the world's sounds (the listener's `timeScale` times the clock's dilation, 0 while
 *  it is paused) and its level (the listener's `volume`). */
export type VoiceHearing = { pace: number; volume: number }

/** What the world around the sound adds this frame: occlusion and the Audio Volumes' walls. */
export type Surroundings = {
  /** The geometry between the listener and the sound. */
  occluded: boolean
  /** The ambient zone's volume and cutoff, and the seconds each takes to get there. */
  zone: { volume: number; volumeTime: number; cutoff: number; cutoffTime: number }
}

export const OPEN_ZONE: Surroundings['zone'] = {
  volume: 1,
  volumeTime: 0,
  cutoff: OPEN_FILTER,
  cutoffTime: 0,
}

/** The samples of a curved fade, as many as `fadeSamples` makes by default. */
const SAMPLES = 64

/** The longest a timer waits, in milliseconds (the browsers' signed 32 bits): past it a timer
 *  fires at once, so a longer wait is cut and asked again when it is over. */
const MAX_TIMER = 2 ** 31 - 1

/** The fewest seconds between two looks at the audio clock while a stop waits on it. */
const STOP_WAIT = 0.02

export type Voice = ReturnType<typeof createVoice>

export function createVoice(mixer: Mixer, spec: VoiceSpec, onEnded: () => void) {
  const { context } = mixer
  /** The pace this sound keeps: the world's, but for an interface sound's. */
  const pace = () => (spec.ui ? 1 : spec.hearing.pace)
  /** Its playback rate: its own pitch at the world's pace. */
  const rate = () => spec.pitch * pace()
  /** Its level: the sound's times the listener's, none while the world holds it (pace 0), for the
   *  rate alone would leave the sample it stands on sounding. */
  const levelOf = () => (!spec.ui && spec.hearing.pace <= 0 ? 0 : spec.volume * spec.hearing.volume)
  const source = context.createBufferSource()
  source.buffer = spec.buffer
  source.loop = spec.loop
  source.playbackRate.value = rate()
  const fader = context.createGain()
  const level = context.createGain()
  level.gain.value = levelOf()
  const occlusion = context.createGain()
  const zone = context.createGain()
  const filter = context.createBiquadFilter()
  filter.type = 'lowpass'
  filter.frequency.value = OPEN_FILTER
  const attenuation = context.createGain()
  const spatial = spec.attenuation?.spatialize === true
  const panner = spatial ? context.createPanner() : null
  if (panner) {
    // The panner only places the sound: the attenuation is worked out here (`attenuation.ts`).
    panner.panningModel = 'equalpower'
    panner.distanceModel = 'linear'
    panner.rolloffFactor = 0
  }
  source.connect(fader).connect(level).connect(occlusion).connect(zone).connect(filter)
  if (panner) filter.connect(panner).connect(attenuation)
  else filter.connect(attenuation)
  attenuation.connect(mixer.input(spec.group))
  // A 2D sound sends nothing to the reverb.
  const send = spec.attenuation?.reverbSend === true ? mixer.send(spec.group) : null
  if (send) attenuation.connect(send)

  let started = false
  let ended = false
  let fadeLevel = 1
  let occludedShare = 0
  let heard = { gain: 1, distance: 0 }
  let stopTimer: ReturnType<typeof setTimeout> | null = null
  /**
   * The fade under way, for a change of pace to time it again. Where the fader stands is worked
   * out from it (`from` to `fadeLevel` along `curve`, `lived` of `total` own seconds at audio
   * time `since`, at `pace`), never read off the parameter, which not every browser answers with
   * the rendered value.
   */
  type Fade = {
    from: number
    curve: FadeCurve
    then: 'hold' | 'stop'
    total: number
    lived: number
    since: number
    pace: number
  }
  let fade: Fade | null = null
  /** The samples of a curved fade, kept to be written again when its pace changes. */
  let samples: Float32Array | undefined
  /** The level last written for the sound (`levelOf`): a pace that changes alone leaves it. */
  let leveled = levelOf()
  source.onended = () => finish()

  const finish = () => {
    if (ended) return
    ended = true
    if (stopTimer) clearTimeout(stopTimer)
    source.disconnect()
    attenuation.disconnect()
    onEnded()
  }

  const stop = () => {
    if (ended) return
    try {
      if (started) source.stop()
    } catch {
      // Already ended on its own.
    }
    finish()
  }

  /** Stopped at `at` on the audio clock, as its fade is: a paused game's held context waits. */
  const stopAt = (at: number) => {
    const left = at - context.currentTime
    if (left <= 0) return stop()
    const wait = Math.min(MAX_TIMER, Math.max(STOP_WAIT, left) * 1000)
    stopTimer = setTimeout(() => stopAt(at), wait)
  }

  const clearStop = () => {
    if (stopTimer) clearTimeout(stopTimer)
    stopTimer = null
  }

  /** How much of the fade has run at `now`, in own seconds. */
  const livedAt = (running: Fade, now: number) =>
    Math.min(running.total, running.lived + (now - running.since) * running.pace)

  /** Where the fader stands at `now`. */
  const faderAt = (now: number) =>
    fade ? fadeAt(fade.curve, fade.from, fadeLevel, livedAt(fade, now) / fade.total) : fadeLevel

  /**
   * Sets the fade going from `running.lived` at the pace it holds: the rest of its curve over the
   * audio seconds the pace makes of the own seconds left. A sound the world holds (pace 0) stays
   * where its fader stands, with no stop armed: both come once the pace is raised.
   */
  const begin = (running: Fade, now: number) => {
    const param = fader.gain
    const share = running.lived / running.total
    const here = fadeAt(running.curve, running.from, fadeLevel, share)
    if (running.pace <= 0) {
      param.cancelScheduledValues(now)
      param.setValueAtTime(here, now)
      return
    }
    const span = (running.total - running.lived) / running.pace
    if (running.curve === 'linear') rampTo(param, fadeLevel, now, span, here)
    else {
      param.cancelScheduledValues(now)
      samples = fadeSamples(running.curve, running.from, fadeLevel, share, SAMPLES, samples)
      param.setValueCurveAtTime(samples, now, span)
    }
    if (running.then === 'stop') stopAt(now + span)
  }

  return {
    spec,
    get started() {
      return started
    },
    get ended() {
      return ended
    },
    /** Metres to the listener at the last frame; 0 for a 2D sound. */
    get distance() {
      return heard.distance
    },
    /** How loud it reaches the listener, for the concurrency's « quietest ». */
    get loudness() {
      const occluded = 1 + ((spec.attenuation?.occlusionVolume ?? 1) - 1) * occludedShare
      return spec.volume * fadeLevel * heard.gain * occluded
    },
    /** Starts `offset` seconds in; a loop wraps it into the buffer. */
    start(offset: number) {
      if (started || ended) return
      started = true
      const duration = spec.buffer.duration
      const into = spec.loop && duration > 0 ? offset % duration : offset
      if (!spec.loop && into >= duration) return finish()
      source.start(context.currentTime, Math.max(0, into))
    },
    stop,
    /** The fader brought to `target` over `seconds` along `curve`; then stopped when asked. */
    fade(target: number, seconds: number, curve: FadeCurve, then: 'hold' | 'stop') {
      if (ended) return
      const now = context.currentTime
      const from = faderAt(now)
      fadeLevel = target
      clearStop()
      if (seconds <= 0) {
        fade = null
        fader.gain.cancelScheduledValues(now)
        fader.gain.setValueAtTime(target, now)
        if (then === 'stop') stop()
        return
      }
      fade = {
        from,
        curve,
        then,
        total: seconds,
        lived: 0,
        since: now,
        pace: pace(),
      }
      begin(fade, now)
    },
    /** The fader at `share` at once: a fade in starts from silence. */
    setFader(share: number) {
      fade = null
      fadeLevel = share
      // Cancelled first: a value set at this very time would be taken off with the rest, and the
      // next fade would start from where the fader was.
      fader.gain.cancelScheduledValues(context.currentTime)
      fader.gain.value = share
    },
    setVolume(volume: number) {
      spec.volume = volume
      leveled = levelOf()
      rampTo(level.gain, leveled, context.currentTime, GLIDE)
    },
    setPitch(pitch: number) {
      spec.pitch = pitch
      rampTo(source.playbackRate, rate(), context.currentTime, GLIDE)
    },
    /**
     * The world's listener changed its pace or its level: the rate and the level follow, and a
     * fade under way is timed again on what is left of it, on the same curve, as soon as the pace
     * changes (a rare event).
     */
    setHearing(hearing: VoiceHearing) {
      const was = fade
      const now = context.currentTime
      spec.hearing = hearing
      rampTo(source.playbackRate, rate(), now, GLIDE)
      const wanted = levelOf()
      if (wanted !== leveled) {
        leveled = wanted
        rampTo(level.gain, wanted, now, GLIDE)
      }
      if (!was || ended) return
      const kept = pace()
      if (kept === was.pace) return
      clearStop()
      const lived = livedAt(was, now)
      if (lived >= was.total) {
        fade = null
        if (was.then === 'stop') stop()
        return
      }
      fade = { ...was, lived, since: now, pace: kept }
      begin(fade, now)
    },
    /**
     * Where the sound and the listener stand this frame, and what lies around them: the panner
     * placed, the attenuation and the cutoffs eased toward what they come to.
     */
    hear(at: Pose | null, listener: Vec3 | null, around: Surroundings) {
      if (ended) return
      const now = context.currentTime
      const settings = spec.attenuation
      let cutoff = Math.min(OPEN_FILTER, around.zone.cutoff)
      if (settings && at && listener) {
        heard = {
          gain: attenuationGain(settings, at, listener),
          distance: Math.hypot(
            listener[0] - at.position[0],
            listener[1] - at.position[1],
            listener[2] - at.position[2],
          ),
        }
        cutoff = Math.min(cutoff, airCutoff(settings, at, listener))
        if (panner) {
          aim(panner.positionX, at.position[0], now, GLIDE)
          aim(panner.positionY, at.position[1], now, GLIDE)
          aim(panner.positionZ, at.position[2], now, GLIDE)
        }
      } else heard = { gain: 1, distance: 0 }
      aim(attenuation.gain, heard.gain, now, GLIDE)

      const easing = easeOver(settings?.occlusionInterpolation ?? 0)
      const wanted = around.occluded ? 1 : 0
      occludedShare = wanted
      const occludedVolume = settings ? 1 + (settings.occlusionVolume - 1) * wanted : 1
      aim(occlusion.gain, occludedVolume, now, easing)
      if (settings && around.occluded) cutoff = Math.min(cutoff, settings.occlusionLowPass)
      aim(zone.gain, around.zone.volume, now, easeOver(around.zone.volumeTime))
      const fading = around.occluded ? easing : easeOver(around.zone.cutoffTime)
      aim(filter.frequency, cutoff, now, fading)
    },
    /** The graph's values, for `sound.status` and the tests. */
    reading() {
      return {
        gain: heard.gain,
        distance: heard.distance,
        cutoff: filter.frequency.value,
        volume: spec.volume,
        pitch: spec.pitch,
        fader: fadeLevel,
        position: panner
          ? [panner.positionX.value, panner.positionY.value, panner.positionZ.value]
          : null,
      }
    },
  }
}
