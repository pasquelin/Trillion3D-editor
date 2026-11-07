import { createRandom } from '@shared/random'
import { REVERB_DEFAULTS, type Reverb } from '@/model/sound'

/**
 * The room an Audio Volume puts round the listener: its reverb effect played by a Web Audio
 * convolver, its impulse response drawn from the effect's fields — noise falling by 60 dB over
 * the decay time, its trebles dying faster as the HF ratio says, sparse at a low density, rough at
 * a low diffusion, after the late delay. A stereo tail, each ear its own noise. Its level is not
 * in it: the effect's gain times the volume's is the wet level (`wetLevel`).
 */

/** 60 dB of decay is a factor of 1000: the natural log the envelope falls along. */
const LN_1000 = Math.log(1000)
/** Seconds of the longest impulse made: past it, a twenty-second hall is cut. */
const MAX_SECONDS = 8

export function reverbSettingsOf(given: Reverb | undefined): Required<Reverb> {
  const settings = { ...REVERB_DEFAULTS }
  for (const [key, value] of Object.entries(given ?? {}))
    if (value !== undefined) Object.assign(settings, { [key]: value })
  return settings
}

/** The impulse response, one array per ear, at `sampleRate`. */
export function reverbImpulse(
  reverb: Required<Reverb>,
  sampleRate: number,
  // Seeded, so a room sounds the same each time it is made.
  random: () => number = createRandom(1).next,
): Float32Array<ArrayBuffer>[] {
  const delay = Math.round(reverb.lateDelay * sampleRate)
  const tail = Math.round(Math.min(MAX_SECONDS, reverb.decayTime) * sampleRate)
  const highDecay = reverb.decayTime * reverb.decayHFRatio
  // A low density leaves gaps between reflections; a low diffusion keeps them sharp.
  const keep = 0.05 + 0.95 * reverb.density
  const smoothing = 0.6 * reverb.diffusion
  return [0, 1].map(() => {
    const samples = new Float32Array(delay + tail)
    let low = 0
    let smooth = 0
    for (let frame = 0; frame < tail; frame++) {
      const seconds = frame / sampleRate
      const noise = random() < keep ? random() * 2 - 1 : 0
      smooth = smooth * smoothing + noise * (1 - smoothing)
      // The trebles fall along their own, shorter decay: what is left above a one-pole low-pass
      // fades faster than what is under it.
      const slow = Math.exp((-LN_1000 * seconds) / reverb.decayTime)
      const fast = Math.exp((-LN_1000 * seconds) / Math.max(1e-3, highDecay))
      low = low + 0.2 * (smooth - low)
      const high = smooth - low
      samples[delay + frame] = low * slow + high * fast
    }
    return samples
  })
}

/** A convolver playing that room, built on `context`. */
export function createReverb(context: BaseAudioContext, reverb: Required<Reverb>): ConvolverNode {
  const channels = reverbImpulse(reverb, context.sampleRate)
  const buffer = context.createBuffer(2, channels[0]?.length ?? 1, context.sampleRate)
  channels.forEach((samples, channel) => buffer.copyToChannel(samples, channel))
  const convolver = context.createConvolver()
  // Brought to one power by Web Audio, whatever its length: the room's gain is the wet level's.
  convolver.normalize = true
  convolver.buffer = buffer
  return convolver
}

/** How loud the room plays: the volume's reverb volume times the effect's gain. */
export const wetLevel = (reverb: Required<Reverb>) =>
  reverb.apply ? reverb.volume * reverb.gain : 0
