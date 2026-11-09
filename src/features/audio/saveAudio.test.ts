import { z } from 'zod'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { registerActions, runAction } from '@/core/actions/registry'
import type { AudioData } from '@/engines/audio/audioData'
import { pushEdit } from '@/engines/audio/edits'
import { encodeWav } from '@/engines/audio/wav'
import { readWav } from '@/engines/audio/wavRead'
import { soundBuffer } from '@/runtime/audio/soundBuffers'
import { useLogStore } from '@/stores/editor'
import { useProjectStore, type ProjectRecord } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { openProjectUrl } from '@/vfs/projectUrls'
import type { FileSystem } from '@/vfs/types'
import { AUDIO_ACTIONS } from './actions'
import { audioEdits } from './audioEdits'
import { saveAudio } from './saveAudio'

/** The project the sounds are files of: their URLs name it (`projectUrl`). */
const AUDIO_PROJECT: ProjectRecord = {
  id: 'sounds',
  name: 'Sounds',
  storage: 'opfs',
  created: 0,
  opened: 0,
}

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
  useProjectStore.setState({ fs, roles: {}, record: AUDIO_PROJECT })
  audioEdits.forget(WIND)
})

describe('saving a compressed sound with unsaved edits', () => {
  it('writes them once as a new WAV, and the take is no longer modified', async () => {
    expect((await runAction('audio.normalize', { path: WIND, targetLufs: -20 })).ok).toBe(true)
    expect(audioEdits.isDirty(WIND)).toBe(true)

    await saveAudio(WIND, 'ui')

    expect(audioEdits.isDirty(WIND)).toBe(false)
    expect(await written()).toHaveLength(1)
  })

  it('says in the log that what plays the original still plays it', async () => {
    await runAction('audio.normalize', { path: WIND, targetLufs: -20 })
    await saveAudio(WIND, 'ui')

    const [copy] = await written()
    const [said] = useLogStore.getState().entries
    expect(said?.level).toBe('warn')
    expect(said?.text).toContain(WIND)
    expect(said?.text).toContain(copy)
  })
})

/** `fs` writing as it does, `meanwhile` run as each write ends: an edit landing during it. */
function editWhileWriting(meanwhile: (path: string) => void) {
  const write = fs.write.bind(fs)
  return vi.spyOn(fs, 'write').mockImplementation(async (path, data) => {
    await write(path, data)
    meanwhile(path)
  })
}

describe('an edit landing while a sound is written', () => {
  const TAKE = 'Audio/Take.wav'

  /** A WAV of the project with one edit its file lacks. */
  async function editedTake() {
    fs = memoryFileSystem({ [TAKE]: encodeWav(tone()) })
    useProjectStore.setState({ fs, roles: {}, record: AUDIO_PROJECT })
    audioEdits.forget(TAKE)
    await runAction('audio.normalize', { path: TAKE, targetLufs: -20 })
  }

  // In no file: the take keeps it, unsaved, and the next save writes it with the rest.
  it('stays unsaved on the source of a new WAV', async () => {
    await runAction('audio.normalize', { path: WIND, targetLufs: -20 })
    editWhileWriting(path => {
      if (path !== WIND) audioEdits.run(WIND, pushEdit({ kind: 'gain', db: 3 }))
    })

    await saveAudio(WIND, 'ui')

    expect(audioEdits.isDirty(WIND)).toBe(true)
    expect(audioEdits.takeOf(WIND).chain.edits.map(edit => edit.kind)).toContain('gain')
  })

  // The source's bytes are the written ones: the take is written again with it, then let go.
  it('is written with the rest when a WAV is applied over itself', async () => {
    await editedTake()
    let landed = false
    const writes = editWhileWriting(() => {
      if (!landed) audioEdits.run(TAKE, pushEdit({ kind: 'gain', db: 3 }))
      landed = true
    })

    expect((await runAction('audio.apply', { path: TAKE })).ok).toBe(true)

    expect(writes).toHaveBeenCalledTimes(2)
    expect(audioEdits.isDirty(TAKE)).toBe(false)
  })

  // A slider dragged through the save: the file holds part of the chain, the take the rest, laid
  // on the samples read before the first write — never on the written ones, which would double it.
  it('is written twice at most, a take still moving staying unsaved', async () => {
    await editedTake()
    const source = await audioEdits.source(TAKE)
    const writes = editWhileWriting(() => audioEdits.run(TAKE, pushEdit({ kind: 'gain', db: 1 })))

    expect((await runAction('audio.apply', { path: TAKE })).ok).toBe(true)

    expect(writes).toHaveBeenCalledTimes(2)
    expect(audioEdits.isDirty(TAKE)).toBe(true)
    expect(await audioEdits.source(TAKE)).toBe(source)
  })

  // Closed without saving while it was written: nothing is laid down again for it.
  it('stays dropped when its tab is closed without saving during the write', async () => {
    await editedTake()
    const writes = editWhileWriting(() => audioEdits.forget(TAKE))

    expect(await runAction('audio.apply', { path: TAKE })).toMatchObject({
      ok: true,
      data: { dropped: true },
    })
    expect(writes).toHaveBeenCalledTimes(1)
    expect(audioEdits.held(TAKE)).toBe(false)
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
    useProjectStore.setState({ fs, roles: {}, record: AUDIO_PROJECT })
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
    await soundBuffer(openProjectUrl(MP3), context as unknown as BaseAudioContext)
    const played = await saved()

    expect(readWav(played)?.sampleRate).toBe(44_100)
    expect(played).toEqual(unplayed)
  })
})
