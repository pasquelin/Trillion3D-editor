import { describe, expect, it, vi } from 'vitest'
import { SECOND } from '@shared/domain/time'
import type { SequenceAudio } from '@/model/sequence'
import { forgetSound } from './audio/soundBuffers'
import { createSequenceSounds, type AudioOut } from './sequenceAudio'

type Started = { offset: number; duration: number; stopped: boolean; gain: number }

/** Web Audio as the sounds use it: every source started is recorded, with where and how long. */
function fakeOut() {
  const started: Started[] = []
  const out = {
    currentTime: 0,
    state: 'running',
    resume: vi.fn(async () => {}),
    destination: {},
    createGain() {
      const gain = { gain: { value: 1 }, connect: (next: unknown) => next }
      return gain
    },
    createBufferSource() {
      const record: Started = { offset: 0, duration: 0, stopped: false, gain: 1 }
      return {
        buffer: null,
        connect: (gain: { gain: { value: number } }) => {
          record.gain = gain.gain.value
          return gain
        },
        start: (_when: number, offset: number, duration: number) => {
          record.offset = offset
          record.duration = duration
          started.push(record)
        },
        stop: () => {
          record.stopped = true
        },
      }
    },
  }
  // `as`: a stand-in with only the members the sounds call.
  return { out: out as unknown as AudioOut, started }
}

const theme: SequenceAudio = {
  id: 'theme',
  path: 'Audio/Theme.wav',
  start: SECOND,
  duration: 4 * SECOND,
  offset: 2 * SECOND,
  volume: 0.5,
}

/** The sounds with their buffer decoded already: the first sync asks, the next one plays. */
async function ready() {
  const { out, started } = fakeOut()
  // `as`: the sounds never look inside a buffer, they hand it to the source.
  const buffer = {} as AudioBuffer
  const sounds = createSequenceSounds(
    () => out,
    async () => buffer,
    vi.fn(),
  )
  sounds.sync([theme], 1.5 * SECOND, true)
  await Promise.resolve()
  await Promise.resolve()
  sounds.stop()
  return { sounds, started }
}

describe("a sequence's sounds", () => {
  it('plays a sound into its class when the classes are given', async () => {
    const { out } = fakeOut()
    const into: unknown[] = []
    // `as`: the gain is followed by what it connects to, nothing else.
    const music = { kind: 'music' } as unknown as AudioNode
    const gain = out.createGain()
    vi.spyOn(out, 'createGain').mockReturnValue(
      Object.assign(gain, { connect: (next: unknown) => (into.push(next), next) }),
    )
    // `as`: the sounds never look inside a buffer, they hand it to the source.
    const buffer = {} as AudioBuffer
    const sounds = createSequenceSounds(
      () => out,
      async () => buffer,
      vi.fn(),
      group => (group === 'music' ? music : null),
    )
    sounds.sync([{ ...theme, group: 'music' }], 1.5 * SECOND, true)
    await Promise.resolve()
    await Promise.resolve()
    sounds.sync([{ ...theme, group: 'music' }], 1.6 * SECOND, true)
    expect(into).toContain(music)
  })

  it('starts a sound where the head stands inside it, at its volume', async () => {
    const { sounds, started } = await ready()
    sounds.sync([theme], 2 * SECOND, true)
    // One second into the sound, which itself starts two seconds into its file.
    expect(started).toEqual([{ offset: 3, duration: 3, stopped: false, gain: 0.5 }])
    sounds.sync([theme], 2.1 * SECOND, true)
    expect(started).toHaveLength(1)
  })

  it('falls silent on a pause and when the head leaves the sound', async () => {
    const { sounds, started } = await ready()
    sounds.sync([theme], 2 * SECOND, true)
    sounds.sync([theme], 2 * SECOND, false)
    expect(started[0]?.stopped).toBe(true)
    sounds.sync([theme], 4.9 * SECOND, true)
    sounds.sync([theme], 5.1 * SECOND, true)
    expect(started.at(-1)?.stopped).toBe(true)
  })

  it('starts again from where a seek or a loop sends the head', async () => {
    const { sounds, started } = await ready()
    sounds.sync([theme], 4 * SECOND, true)
    sounds.sync([theme], 2 * SECOND, true)
    expect(started.map(one => [one.offset, one.stopped])).toEqual([
      [5, true],
      [3, false],
    ])
  })
})

describe('a sequence sound whose file changed', () => {
  it('is read again once the page is told, and only then', async () => {
    const { out } = fakeOut()
    // `as`: the sounds never look inside a buffer, they hand it to the source.
    const load = vi.fn(async () => ({}) as AudioBuffer)
    const sounds = createSequenceSounds(() => out, load, vi.fn())
    const play = async (time: number) => {
      sounds.sync([theme], time * SECOND, true)
      await Promise.resolve()
      await Promise.resolve()
      sounds.stop()
    }
    await play(1.5)
    await play(2)
    expect(load).toHaveBeenCalledTimes(1)

    forgetSound(theme.path)
    await play(2)
    expect(load).toHaveBeenCalledTimes(2)
  })
})
