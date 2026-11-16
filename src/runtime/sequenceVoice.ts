import type { SequenceSoundVoice } from 'trillion3d'
import type { SequenceAudio } from '@/model/sequence'
import type { SoundGroup } from '@/model/sound'
import { messageOf } from '@shared/guards'
import { wakePageAudio } from './audio/pageContext'
import { soundVersion } from './audio/soundBuffers'
import type { WorldAudio } from './audio/worldAudio'
import type { Pace } from './sequencePace'

/**
 * The voice an audio track of the engine's sequence plays a sound with: the page's Web Audio,
 * through the project's sound classes. The engine's track decides when it starts, seeks, stops and
 * how loud and how high it is; this only makes the sound, and tells it the clock it plays on so
 * the track can find a drift. Where a `Pace` is given (the world's), the sounds follow it: they
 * play at its rate and loudness, held while the world is, and tell its clock to the track, so a
 * dilated sequence and its dialogue stay together. A voice made with a `keep` key outlives the
 * sequence it was made for (see `SequenceVoices.voice`). While the world's sound is off
 * (`worldAudio`), a voice keeps no sound and only its ask: told the sound is back, it starts where
 * its clock says the sound stands. Shared by the editor's preview, play mode and the exported game.
 */

/** A sound of a sequence, for what makes it the same one: its file, and where it plays. The
 *  `keep` key of its voice, so a sequence made again while it plays does not restart it. */
export const soundKey = (sound: SequenceAudio) => `${sound.id}|${sound.start}|${sound.offset}`

/** What this needs of Web Audio: one context's sources and gains. */
type AudioOut = {
  readonly currentTime: number
  readonly state: string
  createBufferSource(): AudioBufferSourceNode
  createGain(): GainNode
  readonly destination: AudioNode
}

type Loading = { version: number; buffer: AudioBuffer | null; waiters: (() => void)[] }

export type SequenceVoices = {
  /**
   * The voice of one sound file, in the class `group` names, looping if asked; silent while the
   * file loads. With a `keep` key, its sound outlives the voice: a voice made later with the same
   * key and file takes the sound over, which goes on playing and is re-timed by that voice's first
   * play or seek (if it stands about there) instead of restarted — a sequence made again while it
   * plays does not restart its dialogue. The old voice's stop is let a moment go by for it.
   */
  voice(path: string, group: SoundGroup | null, loop: boolean, keep?: string): SequenceSoundVoice
  /** Lets go of the kept sounds whose key is not in `keys`, silenced. */
  keepOnly(keys: ReadonlySet<string>): void
  /** Silences every voice made and lets them go: a sequence let go. */
  stopAll(): void
}

/** How far a sound may stand from where it is asked to start, and be re-timed, not restarted. */
const RETIME = 0.15
/** How long a kept sound waits for a voice to take it over before the old one's stop lands. */
const HANDOVER_MS = 60

/** One sound as it plays: what a voice, or the voices that follow one another, drive. */
type Line = {
  readonly path: string
  readonly group: SoundGroup | null
  readonly loop: boolean
  /** The voice that last asked it to play, whose stop is the one that silences it. */
  owner: object | null
  volume: number
  pitch: number
  ask(offset: number): void
  silence(): void
  /** Plays at the pace and loudness the world has now. */
  retime(): void
  /** The world's sound gone (`on` false): the sound cut, its ask kept; back: started from it. */
  follow(on: boolean): void
  clock(): number | undefined
}

export function createSequenceVoices(
  out: () => AudioOut | null,
  load: (path: string) => Promise<AudioBuffer>,
  warn: (text: string) => void,
  /** Where a sound of a class plays into (the project's sound classes); absent, the speakers. */
  bus?: (group: SoundGroup | null) => AudioNode | null,
  /** The world's pace; absent, the sounds play at their own. */
  pace?: Pace,
  /** The world's sound going off and coming back (`WorldAudio.onSwitch`); absent, it never does. */
  switched?: WorldAudio['onSwitch'],
): SequenceVoices {
  /** Each file's buffer at the version the page last heard of (`forgetSound`), if loaded. */
  const buffers = new Map<string, Loading>()
  /** The sounds standing, and those of them kept by key. */
  const lines = new Set<Line>()
  const kept = new Map<string, Line>()
  /** The one listener on the world's clock, fanned out to every sound. */
  let offChange: (() => void) | undefined
  /** The one listener on the world's sound going off and coming back, fanned out too. */
  let offSwitch: (() => void) | undefined

  /**
   * The voices' clock, in seconds: the world's where paced — it runs while the audio is off, as
   * the sequence's head does —, else the context's; none with neither.
   */
  const clockNow = (): number | undefined => (pace ? pace.clock() : out()?.currentTime)
  /** The clock's seconds from `at` to `now`, none where either is unknown. */
  const elapsed = (at: number | undefined, now: number | undefined): number =>
    at === undefined || now === undefined ? 0 : Math.max(0, now - at)

  /**
   * The buffer of a file, or null while it loads: `then`, if given, is called once it has, whoever
   * asked first. A file read again at another version keeps the ones still waiting for the first.
   */
  const bufferOf = (path: string, then?: () => void): AudioBuffer | null => {
    const version = soundVersion(path)
    const known = buffers.get(path)
    if (known?.version === version) {
      if (!known.buffer && then) known.waiters.push(then)
      return known.buffer
    }
    const waiters = [...(known && !known.buffer ? known.waiters : []), ...(then ? [then] : [])]
    const asked: Loading = { version, buffer: null, waiters }
    buffers.set(path, asked)
    load(path)
      .then(buffer => {
        if (buffers.get(path) !== asked) return
        asked.buffer = buffer
        for (const waiter of asked.waiters.splice(0)) waiter()
      })
      .catch(error => warn(`${path} could not be played: ${messageOf(error)}`))
    return null
  }

  function makeLine(path: string, group: SoundGroup | null, loop: boolean): Line {
    let source: AudioBufferSourceNode | null = null
    let gain: GainNode | null = null
    /**
     * Where in the file the sound was asked to be, and when on the voices' clock (`clockNow`): a
     * file read late, or a sound back after the audio was off, starts where it stands by now.
     */
    let asked: { offset: number; at: number | undefined } | null = null
    /** The file's length once it plays: what a looping sound's position wraps round. */
    let length = 0
    /** Whether this sound already waits for its file: the latest ask is the one it starts on. */
    let pending = false
    const line: Line = {
      path,
      group,
      loop,
      owner: null,
      volume: 1,
      pitch: 1,
      ask,
      silence,
      retime,
      follow,
      clock: () => (out()?.state === 'running' ? clockNow() : undefined),
    }
    /** The gain and the rate the world sets on top of the track's volume and pitch. */
    const loudness = () => line.volume * (pace?.volume() ?? 1)
    const speed = () => line.pitch * (pace?.rate() ?? 1)

    /** The sound under way stopped, its ask kept. */
    function cut() {
      if (!source) return
      try {
        source.stop()
      } catch {
        // Already ended on its own.
      }
      source.disconnect()
      source = null
      gain?.disconnect()
      gain = null
    }

    function silence() {
      asked = null
      cut()
    }

    function follow(on: boolean) {
      if (!on) cut()
      else if (asked && !source) start()
    }

    function retime() {
      if (source) source.playbackRate.value = speed()
      if (gain) gain.gain.value = loudness()
    }

    const loaded = () => {
      pending = false
      if (asked) start()
    }

    function start() {
      const context = out()
      // The audio off (`worldAudio`), or a page with no Web Audio: no sound kept — the one under
      // way cut —, none decoded; the ask stands, started from once the sound is back (`follow`).
      if (!context) return cut()
      const buffer = bufferOf(path, pending ? undefined : loaded)
      if (!buffer) pending = true
      if (!buffer || !asked) return
      const now = clockNow()
      // Where the sound stands by now: the clock's seconds since the ask, at its pitch — the
      // world's clock already carries its pause and its dilation.
      const from = asked.offset + elapsed(asked.at, now) * line.pitch
      cut()
      asked = { offset: from, at: now }
      length = buffer.duration
      source = context.createBufferSource()
      source.buffer = buffer
      source.loop = loop
      source.playbackRate.value = speed()
      gain = context.createGain()
      gain.gain.value = loudness()
      source.connect(gain).connect(bus?.(group) ?? context.destination)
      // A looping sound, sought past its end, is that far into its lap.
      source.start(0, loop ? from % buffer.duration : Math.min(from, buffer.duration))
    }

    /** Whether the sound sounds about at `offset` now: a lap away counts, for a loop. */
    function standsNear(offset: number, now: number | undefined): boolean {
      if (!source || !asked) return false
      const apart = asked.offset + elapsed(asked.at, now) * line.pitch - offset
      const wrapped = loop && length > 0 ? ((apart % length) + length) % length : Math.abs(apart)
      return Math.min(wrapped, loop && length > 0 ? length - wrapped : wrapped) <= RETIME
    }

    function ask(offset: number) {
      wakePageAudio()
      // Dated on the world's clock, which runs while the audio is off.
      const now = clockNow()
      // Sounding about there already: re-timed from now on, not restarted.
      const near = standsNear(offset, now)
      asked = { offset, at: now }
      if (!near) start()
    }

    return line
  }

  return {
    stopAll() {
      for (const line of lines) line.silence()
      lines.clear()
      kept.clear()
      offChange?.()
      offChange = undefined
      offSwitch?.()
      offSwitch = undefined
    },
    keepOnly(keys) {
      for (const [key, line] of kept)
        if (!keys.has(key)) {
          line.silence()
          lines.delete(line)
          kept.delete(key)
        }
    },
    voice(path, group, loop, keep) {
      let line = keep ? kept.get(keep) : undefined
      if (line && (line.path !== path || line.group !== group || line.loop !== loop)) {
        line.silence()
        lines.delete(line)
        line = undefined
      }
      if (!line) {
        line = makeLine(path, group, loop)
        lines.add(line)
        if (keep) kept.set(keep, line)
        // The world's clock changed: every sound plays from where it is at the new pace.
        offChange ??= pace?.onChange(() => {
          for (const one of lines) one.retime()
        })
        offSwitch ??= switched?.(on => {
          for (const one of lines) one.follow(on)
        })
      }
      const sound = line
      const token = {}
      const claim = (offset: number) => {
        sound.owner = token
        sound.ask(offset)
      }
      const stop = () => {
        // A kept sound is let go of a moment late: the voice that takes it over claims it first.
        const silence = () => {
          if (sound.owner !== token) return
          sound.owner = null
          sound.silence()
        }
        if (keep) setTimeout(silence, HANDOVER_MS)
        else silence()
      }
      return {
        play: claim,
        seek: claim,
        stop,
        get volume() {
          return sound.volume
        },
        set volume(next: number) {
          sound.volume = next
          sound.retime()
        },
        get pitch() {
          return sound.pitch
        },
        set pitch(next: number) {
          sound.pitch = next
          sound.retime()
        },
        get clock() {
          return sound.clock()
        },
      }
    },
  }
}
