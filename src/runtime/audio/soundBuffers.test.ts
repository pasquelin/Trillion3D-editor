import { afterEach, describe, expect, it, vi } from 'vitest'
import { encodeWav } from '@/engines/audio/wav'
import {
  forgetAllSounds,
  forgetSound,
  soundBuffer,
  soundData,
  soundDuration,
  soundVersion,
} from './soundBuffers'

const decodes = vi.hoisted(() => ({ count: 0 }))
vi.mock('@/helpers/audioDecode', () => ({
  // One channel as long as the file has bytes: what was decoded can be told apart.
  decodeSoundBytes: async (bytes: Uint8Array) => {
    decodes.count += 1
    return { sampleRate: 8000, channels: [new Float32Array(bytes.length).fill(0.5)] }
  },
}))

const reader = (bytes: number) => vi.fn(async () => new Uint8Array(bytes))

/** A context that makes buffers and decodes at its own rate: what the cache asks of one. */
function fakeContext() {
  const made: AudioBuffer[] = []
  const decoded = { count: 0 }
  const createBuffer = (channels: number, length: number, sampleRate: number) => {
    const arrays = Array.from({ length: channels }, () => new Float32Array(length))
    const buffer = {
      sampleRate,
      length,
      duration: length / sampleRate,
      numberOfChannels: channels,
      getChannelData: (channel: number) => arrays[channel],
      copyFromChannel: (into: Float32Array, channel: number) => into.set(arrays[channel] ?? []),
    }
    // `as`: the cache reads these members of a buffer, nothing else.
    made.push(buffer as unknown as AudioBuffer)
    return buffer
  }
  const context = {
    createBuffer,
    async decodeAudioData(bytes: ArrayBuffer) {
      decoded.count += 1
      return createBuffer(1, bytes.byteLength, 48_000)
    },
  }
  // `as`: the stand-in carries the members the cache calls.
  return { context: context as unknown as BaseAudioContext, made, decoded }
}

afterEach(() => {
  decodes.count = 0
  vi.unstubAllGlobals()
})

describe('the page’s decoded sounds', () => {
  it('decodes one version of a file once, for every caller', async () => {
    const read = reader(4)
    const [one, other] = await Promise.all([
      soundData('Audio/A.wav?r=0', read),
      soundData('Audio/A.wav?r=0', read),
    ])
    expect(one).toBe(other)
    expect(read).toHaveBeenCalledTimes(1)
    expect(decodes.count).toBe(1)
  })

  it('decodes a file written since, and lets the version before go', async () => {
    const first = await soundData('Audio/B.wav?r=0', reader(4))
    const written = await soundData('Audio/B.wav?r=1', reader(8))
    expect(written.channels[0]?.length).toBe(8)
    expect(await soundData('Audio/B.wav?r=0', reader(4))).not.toBe(first)
  })

  it('reads a file again once told it changed, and says so to what holds it by path', async () => {
    const read = reader(4)
    const url = 'http://editor/@project/p1/Audio/C.wav?r=0'
    await soundData(url, read)
    const version = soundVersion('Audio/C.wav')
    forgetSound('Audio/C.wav')
    await soundData(url, read)
    expect(read).toHaveBeenCalledTimes(2)
    expect(soundVersion('Audio/C.wav')).toBe(version + 1)
  })

  it('asks again for a file that could not be read, rather than keep the failure', async () => {
    const read = vi
      .fn<() => Promise<Uint8Array>>()
      .mockRejectedValueOnce(new Error('404'))
      .mockResolvedValue(new Uint8Array(2))
    await expect(soundData('Audio/D.wav?r=0', read)).rejects.toThrow('404')
    await expect(soundData('Audio/D.wav?r=0', read)).resolves.toBeDefined()
  })

  it('makes one buffer of a fetched file, decoded straight for the context', async () => {
    const fetches = vi.fn(async () => new Response(new Uint8Array(6)))
    vi.stubGlobal('fetch', fetches)
    const { context, made, decoded } = fakeContext()
    const url = 'http://editor/@project/p1/Audio/E.mp3?r=0'
    const [one, other] = await Promise.all([soundBuffer(url, context), soundBuffer(url, context)])
    expect(one).toBe(other)
    expect(made).toHaveLength(1)
    expect(fetches).toHaveBeenCalledTimes(1)
    expect(decoded.count).toBe(1)
    // No plain arrays on the way: they would be a second copy and a second resampling.
    expect(decodes.count).toBe(0)
  })

  it('gives a played compressed file the samples and the length of an unplayed one', async () => {
    vi.stubGlobal('fetch', async () => new Response(new Uint8Array(6)))
    const { context } = fakeContext()
    const url = 'http://editor/@project/p1/Audio/P.mp3?r=0'
    await soundBuffer(url, context)
    // The stand-in decoder's rate, not the context's: a save does not hang on what was played.
    expect(await soundDuration(url)).toBe(6 / 8000)
    const samples = await soundData(url)
    expect(samples.sampleRate).toBe(8000)
    expect(await soundData(url)).toBe(samples)
  })

  it('plays a WAV at its own rate, as its take is applied', async () => {
    const samples = { sampleRate: 8_000, channels: [new Float32Array(16)] }
    vi.stubGlobal('fetch', async () => new Response(encodeWav(samples)))
    const { context, decoded } = fakeContext()
    const buffer = await soundBuffer('http://editor/@project/p1/Audio/W.wav?r=0', context)
    expect(buffer.sampleRate).toBe(8_000)
    expect(decoded.count).toBe(0)
  })

  it('makes the buffer of samples an editor asked for first, and lets them go', async () => {
    const { context, decoded } = fakeContext()
    const url = 'http://editor/@project/p1/Audio/G.mp3?r=0'
    const first = await soundData(url, reader(4))
    const buffer = await soundBuffer(url, context)
    expect(buffer.sampleRate).toBe(first.sampleRate)
    expect(decoded.count).toBe(0)
    expect(await soundData(url)).not.toBe(first)
  })

  it('keeps no copy of a played sound’s samples, and reads its length off its buffer', async () => {
    const samples = { sampleRate: 8_000, channels: [new Float32Array(16)] }
    vi.stubGlobal('fetch', async () => new Response(encodeWav(samples)))
    const { context } = fakeContext()
    const url = 'http://editor/@project/p1/Audio/F.wav?r=0'
    await soundBuffer(url, context)
    expect(decodes.count).toBe(0)
    // Each ask copies them out anew: one held beside the buffer would double the sound's weight.
    expect(await soundData(url)).not.toBe(await soundData(url))
    expect(await soundDuration(url)).toBe(16 / 8000)
    expect(decodes.count).toBe(0)
  })

  it('measures a sound once and keeps the number, not its samples', async () => {
    const read = reader(4)
    const url = 'http://editor/@project/p1/Audio/H.wav?r=0'
    expect(await soundDuration(url, read)).toBe(4 / 8000)
    expect(await soundDuration(url, read)).toBe(4 / 8000)
    expect(read).toHaveBeenCalledTimes(1)
    await soundData(url, read)
    expect(read).toHaveBeenCalledTimes(2)
  })

  it('lets every sound go at once, and tells what holds one by path', async () => {
    const read = reader(4)
    const url = 'http://editor/@project/p1/Audio/I.wav?r=0'
    await soundData(url, read)
    const version = soundVersion('Audio/I.wav')
    forgetAllSounds()
    await soundData(url, read)
    expect(read).toHaveBeenCalledTimes(2)
    expect(soundVersion('Audio/I.wav')).toBe(version + 1)
  })
})
