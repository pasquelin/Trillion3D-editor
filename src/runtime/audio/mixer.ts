import {
  groupSettingsOf,
  MIX_GROUPS,
  type ConcurrencyRule,
  type MixGroup,
  type ProjectAudio,
  type SoundGroup,
} from '@/model/sound'

/**
 * The sound classes on one Web Audio context: Master, and its children Music, SFX and Voice,
 * each a gain the project sets (Project Settings › Audio) and a script may override for a while
 * (`game.audio`). A sound joins its class's input; what it sends to the reverb of the Audio Volume
 * the listener stands in goes through its class's volume too, then Master.
 */
export type Mixer = {
  readonly context: BaseAudioContext
  /** Asks a context the page started before any gesture to run (the autoplay rule). */
  wake(): void
  /** Where a sound of `group` plays into; Master's own for a sound with no group. */
  input(group: SoundGroup | null): AudioNode
  /** Where its reverb send plays into, after its class's volume. */
  send(group: SoundGroup | null): AudioNode
  /** What the Audio Volumes' reverbs listen to; silent by itself, it plays nowhere. */
  readonly reverbBus: AudioNode
  /** Master: where the reverbs play out. */
  readonly output: AudioNode
  /** The project's classes, their volumes eased in over a few milliseconds. */
  apply(audio: ProjectAudio | undefined): void
  /** A class's volume for a while, over the project's: a script's override. */
  override(group: MixGroup, volume: number, seconds: number): void
  /** Every override let go, as a game that ends lets go of its sound mixes. */
  clearOverrides(seconds?: number): void
  /** The volume a class plays at now: the project's, times its override. */
  volumeOf(group: MixGroup): number
  /** How many of a class's sounds may play at once, and which gives way past that. */
  limitOf(group: MixGroup): { maxCount: number | null; rule: ConcurrencyRule }
}

/** Seconds a volume set from the settings takes: long enough not to click. */
const SETTLE = 0.02

/** Seconds a value read every frame is eased over, so a frame's step is never heard. */
export const GLIDE = 0.03

/**
 * `param` brought to `value` from now, in a straight line over `seconds` (at once for 0), from
 * `from` — where the caller knows it stands, not every browser answering `param.value` with the
 * rendered value mid-ramp — else from its value.
 */
export function rampTo(
  param: AudioParam,
  value: number,
  now: number,
  seconds: number,
  from?: number,
): void {
  param.cancelScheduledValues(now)
  if (seconds <= 0) {
    param.setValueAtTime(value, now)
    return
  }
  param.setValueAtTime(from ?? param.value, now)
  param.linearRampToValueAtTime(value, now + seconds)
}

/** What each parameter was last aimed at: a parameter is its own key, so one map serves all. The
 *  invariant: a parameter that is aimed has no other writer (no ramp, no direct set), or this
 *  would skip a value it no longer holds. */
const aimed = new WeakMap<AudioParam, number>()

/**
 * `setTargetAtTime` that leaves alone a parameter already aimed at that value: what a frame reads
 * again and again is asked of the audio thread only when it changed.
 */
export function aim(param: AudioParam, value: number, now: number, ease: number): void {
  if (aimed.get(param) === value) return
  aimed.set(param, value)
  param.setTargetAtTime(value, now, ease)
}

/** The time constant a value takes to come to a target in `seconds`: never under `floor`. */
export const easeOver = (seconds: number, floor = GLIDE) => Math.max(floor, seconds / 3)

/** `wake` lets a suspended context run again, where its page allows (`pageMixer.ts`). */
export function createMixer(context: BaseAudioContext, wake?: () => void) {
  const master = context.createGain()
  master.connect(context.destination)
  const reverbBus = context.createGain()
  const masterIn = context.createGain()
  masterIn.connect(master)
  const classes = new Map<SoundGroup, { dry: GainNode; wet: GainNode }>()
  let audio: ProjectAudio | undefined
  const overrides = new Map<MixGroup, number>()

  const classOf = (group: SoundGroup) => {
    let found = classes.get(group)
    if (!found) {
      const dry = context.createGain()
      const wet = context.createGain()
      dry.connect(master)
      wet.connect(reverbBus)
      dry.gain.value = wet.gain.value = volumeOf(group)
      found = { dry, wet }
      classes.set(group, found)
    }
    return found
  }

  const volumeOf = (group: MixGroup) =>
    groupSettingsOf(audio, group).volume * (overrides.get(group) ?? 1)

  const write = (group: MixGroup, seconds: number) => {
    const now = context.currentTime
    const volume = volumeOf(group)
    if (group === 'master') return rampTo(master.gain, volume, now, seconds)
    const own = classes.get(group)
    if (!own) return
    rampTo(own.dry.gain, volume, now, seconds)
    rampTo(own.wet.gain, volume, now, seconds)
  }

  const mixer: Mixer = {
    context,
    wake: () => wake?.(),
    input: group => (group ? classOf(group).dry : masterIn),
    send: group => (group ? classOf(group).wet : reverbBus),
    reverbBus,
    output: master,
    apply(next) {
      audio = next
      for (const group of MIX_GROUPS) write(group, SETTLE)
    },
    override(group, volume, seconds) {
      overrides.set(group, Math.max(0, volume))
      write(group, Math.max(0, seconds))
    },
    clearOverrides(seconds = SETTLE) {
      const held = [...overrides.keys()]
      overrides.clear()
      for (const group of held) write(group, seconds)
    },
    volumeOf,
    limitOf: group => {
      const { maxCount, rule } = groupSettingsOf(audio, group)
      return { maxCount, rule }
    },
  }
  return mixer
}
