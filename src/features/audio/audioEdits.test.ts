import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { frameCount, type AudioData } from '@/engines/audio/audioData'
import { encodeWav } from '@/engines/audio/wav'
import { soundBuffer, soundVersion } from '@/runtime/audio/soundBuffers'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { openInStore } from '@/testing/project-fixtures'
import { openProjectUrl } from '@/vfs/projectUrls'
import { audioEdits } from './audioEdits'

const PATH = 'Audio/Wind.wav'

const silence = (frames: number): AudioData => ({
  sampleRate: 8_000,
  channels: [new Float32Array(frames)],
})

const openProject = (frames: number) =>
  openInStore(memoryFileSystem({ [PATH]: encodeWav(silence(frames)) }), 'sounds')

beforeAll(() => {
  // The samples are asked for by the project URL the viewport plays them from.
  vi.stubGlobal('location', { origin: 'http://editor' })
})

beforeEach(() => audioEdits.forget(PATH))

describe('a sound of the open project', () => {
  it('is that project’s, whatever another one held at the same path', async () => {
    openProject(800)
    expect(frameCount(await audioEdits.source(PATH))).toBe(800)
    openProject(400)
    expect(frameCount(await audioEdits.source(PATH))).toBe(400)
  })

  it('tells what holds it by path that another project opened', () => {
    openProject(800)
    const before = soundVersion(PATH)
    openProject(400)
    expect(soundVersion(PATH)).toBeGreaterThan(before)
  })

  it('copies a played sound’s samples out once per take, not once per action', async () => {
    openProject(800)
    const url = openProjectUrl(PATH)
    vi.stubGlobal('fetch', async () => new Response(encodeWav(silence(800))))
    const buffer = {
      sampleRate: 8_000,
      length: 800,
      numberOfChannels: 1,
      getChannelData: () => new Float32Array(800),
      copyFromChannel: () => undefined,
    }
    // `as`: the stand-in carries the one member the cache calls for a WAV, and what it reads back.
    await soundBuffer(url, { createBuffer: () => buffer } as unknown as BaseAudioContext)
    const first = await audioEdits.source(PATH)
    expect(await audioEdits.source(PATH)).toBe(first)
    audioEdits.applied(PATH)
    expect(await audioEdits.source(PATH)).not.toBe(first)
  })
})
