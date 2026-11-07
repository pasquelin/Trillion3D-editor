import type { AttenuationSettings, SoundGroup } from '@/model/sound'
import { airCutoff, attenuationGain, OPEN_FILTER, type Pose, type Vec3 } from './attenuation'
import { fadeSamples, type FadeCurve } from './fades'
import { rampTo, type Mixer } from './mixer'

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
  /** Null: a 2D sound, heard the same wherever the listener stands. */
  attenuation: AttenuationSettings | null
}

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

/** Seconds a value read every frame is eased over, so a frame's step is never heard. */
const GLIDE = 0.03

/** The fewest seconds between two looks at the audio clock while a stop waits on it. */
const STOP_WAIT = 0.02

export type Voice = ReturnType<typeof createVoice>

export function createVoice(mixer: Mixer, spec: VoiceSpec, onEnded: () => void) {
  const { context } = mixer
  const source = context.createBufferSource()
  source.buffer = spec.buffer
  source.loop = spec.loop
  source.playbackRate.value = spec.pitch
  const fader = context.createGain()
  const level = context.createGain()
  level.gain.value = spec.volume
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
    stopTimer = setTimeout(() => stopAt(at), Math.max(STOP_WAIT, left) * 1000)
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
      const param = fader.gain
      param.cancelScheduledValues(now)
      if (seconds <= 0) param.setValueAtTime(target, now)
      else if (curve === 'linear') rampTo(param, target, now, seconds)
      else param.setValueCurveAtTime(fadeSamples(curve, fadeLevel, target), now, seconds)
      fadeLevel = target
      if (stopTimer) clearTimeout(stopTimer)
      stopTimer = null
      if (then === 'stop') stopAt(now + seconds)
    },
    /** The fader at `share` at once: a fade in starts from silence. */
    setFader(share: number) {
      fadeLevel = share
      fader.gain.setValueAtTime(share, context.currentTime)
    },
    setVolume(volume: number) {
      spec.volume = volume
      rampTo(level.gain, volume, context.currentTime, GLIDE)
    },
    setPitch(pitch: number) {
      spec.pitch = pitch
      rampTo(source.playbackRate, pitch, context.currentTime, GLIDE)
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
          panner.positionX.setTargetAtTime(at.position[0], now, GLIDE)
          panner.positionY.setTargetAtTime(at.position[1], now, GLIDE)
          panner.positionZ.setTargetAtTime(at.position[2], now, GLIDE)
        }
      } else heard = { gain: 1, distance: 0 }
      attenuation.gain.setTargetAtTime(heard.gain, now, GLIDE)

      const easing = Math.max(GLIDE, (settings?.occlusionInterpolation ?? 0) / 3)
      const wanted = around.occluded ? 1 : 0
      occludedShare = wanted
      const occludedVolume = settings ? 1 + (settings.occlusionVolume - 1) * wanted : 1
      occlusion.gain.setTargetAtTime(occludedVolume, now, easing)
      if (settings && around.occluded) cutoff = Math.min(cutoff, settings.occlusionLowPass)
      zone.gain.setTargetAtTime(
        around.zone.volume,
        now,
        Math.max(GLIDE, around.zone.volumeTime / 3),
      )
      const cutoffTime = around.occluded ? easing : around.zone.cutoffTime / 3
      filter.frequency.setTargetAtTime(cutoff, now, Math.max(GLIDE, cutoffTime))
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
