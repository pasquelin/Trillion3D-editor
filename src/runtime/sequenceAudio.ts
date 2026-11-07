import { SECOND, type Us } from '@shared/domain/time'
import type { SequenceAudio } from '@/model/sequence'
import type { SoundGroup } from '@/model/sound'
import { wakePageAudio } from './audio/pageContext'
import { soundVersion } from './audio/soundBuffers'
import { runningTime } from './sequenceClock'

/**
 * A sequence's sounds, played on its clock with Web Audio — the engine has no sound of its own
 * yet (`docs/fr/ecarts-moteur.md`). Each sound starts where the head stands inside it, stops
 * when the head leaves it, pauses with the sequence, and starts again where a seek or a loop
 * sends the head. Shared by the editor's preview, play mode and the exported game.
 */

/** What this needs of Web Audio: one context's sources and gains. */
export type AudioOut = {
  readonly currentTime: number
  readonly state: string
  createBufferSource(): AudioBufferSourceNode
  createGain(): GainNode
  readonly destination: AudioNode
}

export type SequenceSounds = {
  /** Every sound the head is inside of sounds, from the right place; none when not playing. */
  sync(sounds: readonly SequenceAudio[], time: Us, playing: boolean): void
  /** Silence, as a stop or a pause leaves it. */
  stop(): void
  /** The clock the sounds play on, in seconds, while it runs; null when it does not. */
  now(): number | null
}

/** A jump of the head longer than this is a seek or a loop: the sounds start again from it. */
const JUMP: Us = SECOND / 4

export function createSequenceSounds(
  out: () => AudioOut | null,
  load: (path: string) => Promise<AudioBuffer>,
  warn: (text: string) => void,
  /** Where a sound of a class plays into (the project's sound classes); absent, the speakers. */
  bus?: (group: SoundGroup | null) => AudioNode | null,
): SequenceSounds {
  /** Each file's buffer at the version the page last heard of (`forgetSound`), null while loading. */
  const buffers = new Map<string, { version: number; buffer: AudioBuffer | null }>()
  const sounding = new Map<string, AudioBufferSourceNode>()
  let last: Us | null = null

  const bufferOf = (path: string): AudioBuffer | null => {
    const version = soundVersion(path)
    const known = buffers.get(path)
    if (known?.version === version) return known.buffer
    const asked = { version, buffer: null }
    buffers.set(path, asked)
    load(path)
      .then(buffer => {
        if (buffers.get(path) === asked) buffers.set(path, { version, buffer })
      })
      .catch(error => warn(`${path} could not be played: ${String(error)}`))
    return null
  }

  const silence = (source: AudioBufferSourceNode) => {
    try {
      source.stop()
    } catch {
      // Already ended on its own.
    }
  }

  const stop = () => {
    for (const source of sounding.values()) silence(source)
    sounding.clear()
    last = null
  }

  return {
    stop,
    now: () => runningTime(out()),
    sync(sounds, time, playing) {
      if (!playing) return stop()
      if (last !== null && (time < last || time - last > JUMP)) stop()
      last = time
      const context = out()
      if (!context) return
      wakePageAudio()
      const wanted = new Set<string>()
      for (const sound of sounds) {
        if (time < sound.start || time >= sound.start + sound.duration) continue
        wanted.add(sound.id)
        if (sounding.has(sound.id)) continue
        const buffer = bufferOf(sound.path)
        if (!buffer) continue
        const source = context.createBufferSource()
        source.buffer = buffer
        const gain = context.createGain()
        gain.gain.value = sound.volume
        source.connect(gain).connect(bus?.(sound.group ?? null) ?? context.destination)
        const into = (time - sound.start) / SECOND
        source.start(0, sound.offset / SECOND + into, sound.duration / SECOND - into)
        sounding.set(sound.id, source)
      }
      for (const [id, source] of sounding)
        if (!wanted.has(id)) {
          silence(source)
          sounding.delete(id)
        }
    },
  }
}
