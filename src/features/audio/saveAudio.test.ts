import { z } from 'zod'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { registerActions, runAction } from '@/core/actions/registry'
import type { AudioData } from '@/engines/audio/audioData'
import { encodeWav } from '@/engines/audio/wav'
import { readWav } from '@/engines/audio/wavRead'
import { soundBuffer } from '@/runtime/audio/soundBuffers'
import { useLogStore } from '@/stores/editor'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { projectUrl } from '@/vfs/projectUrls'
import type { FileSystem } from '@/vfs/types'
import { AUDIO_ACTIONS } from './actions'
import { audioEdits } from './audioEdits'
import { saveAudio } from './saveAudio'

const Written = z.object({ path: z.string() })

/** A compressed take, as the decoder reads it: WAV bytes under an .mp3 name decode all the same. */
const WIND = 'Audio/Wind.mp3'

function tone(): AudioData {
  const samples = new Float32Array(8_000)
  for (let frame = 0; frame < samples.length; frame++) samples[frame] = 0.5 * Math.sin(frame / 3)
  return { sampleRate: 8_000, channels: [samples] }
}

let fs: FileSystem

/** The WAV files the sounds folder holds besides the source. */
const written = async () =>
  (await fs.list('Audio')).map(entry => entry.path).filter(path => path.endsWith('.wav'))

beforeAll(() => {
  registerActions(AUDIO_ACTIONS)
  // The take editor asks for samples by the project URL the viewport plays them from.
  vi.stubGlobal('location', { origin: 'http://editor' })
})

beforeEach(() => {
  fs = memoryFileSystem({ [WIND]: encodeWav(tone()) })
  useProjectStore.setState({ fs, roles: {} })
  audioEdits.forget(WIND)
})

describe('saving a compressed sound with unsaved edits', () => {
  it('writes them once as a new WAV, and the take is no longer modified', async () => {
    expect((await runAction('audio.normalize', { path: WIND, targetLufs: -20 })).ok).toBe(true)
    expect(audioEdits.isDirty(WIND)).toBe(true)

    expect(await saveAudio(WIND)).toBe(true)

    expect(audioEdits.isDirty(WIND)).toBe(false)
    expect(await written()).toHaveLength(1)
  })

  it('says in the log that what plays the original still plays it', async () => {
    await runAction('audio.normalize', { path: WIND, targetLufs: -20 })
    await saveAudio(WIND)

    const [copy] = await written()
    const [said] = useLogStore.getState().entries
    expect(said?.level).toBe('warn')
    expect(said?.text).toContain(WIND)
    expect(said?.text).toContain(copy)
  })
})

describe('what a compressed sound saves', () => {
  const MP3 = 'Audio/Theme.mp3'
  /** One second of a ramp at `rate`: what a browser decodes a compressed file to, at its rate. */
  const decodedAt = (rate: number) => {
    const samples = Float32Array.from({ length: rate }, (_unused, frame) => frame / rate)
    const buffer = {
      sampleRate: rate,
      length: rate,
      duration: 1,
      numberOfChannels: 1,
      getChannelData: () => samples,
      copyFromChannel: (into: Float32Array) => into.set(samples),
    }
    // `as`: the members the decoder and the cache read of a buffer.
    return buffer as unknown as AudioBuffer
  }
  const saved = async () => {
    const result = await runAction('audio.saveAs', { path: MP3, name: 'Saved' })
    if (!result.ok) throw new Error(result.error)
    return fs.read(Written.parse(result.data).path)
  }
  const openProject = () => {
    fs = memoryFileSystem({ [MP3]: 'ID3 compressed' })
    useProjectStore.setState({ fs, roles: {} })
  }

  beforeEach(() => {
    vi.stubGlobal(
      'OfflineAudioContext',
      class {
        constructor(
          readonly channels: number,
          readonly length: number,
          readonly rate: number,
        ) {}
        decodeAudioData = async () => decodedAt(this.rate)
      },
    )
    vi.stubGlobal('fetch', async () => new Response('ID3 compressed'))
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.stubGlobal('location', { origin: 'http://editor' })
  })

  it('is the same whether or not it was played first', async () => {
    openProject()
    const unplayed = await saved()

    openProject()
    // The page's context decodes at its own rate: what the sound was played at.
    const context = { decodeAudioData: async () => decodedAt(48_000) }
    // `as`: the one member the cache calls for a compressed file.
    await soundBuffer(projectUrl(MP3), context as unknown as BaseAudioContext)
    const played = await saved()

    expect(readWav(played)?.sampleRate).toBe(44_100)
    expect(played).toEqual(unplayed)
  })
})
