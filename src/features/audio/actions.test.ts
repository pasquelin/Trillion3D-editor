import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { registerActions, runAction } from '@/core/actions/registry'
import { durationOf, type AudioData } from '@/engines/audio/audioData'
import { encodeWav } from '@/engines/audio/wav'
import { readWav } from '@/engines/audio/wavRead'
import { useProjectStore, type ProjectRecord } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import type { FileSystem } from '@/vfs/types'
import { AUDIO_ACTIONS } from './actions'
import { audioEdits } from './audioEdits'

/** The project the sounds are files of: their URLs name it (`projectUrl`). */
const AUDIO_PROJECT: ProjectRecord = {
  id: 'sounds',
  name: 'Sounds',
  storage: 'opfs',
  created: 0,
  opened: 0,
}

const PATH = 'Audio/Bell.wav'
const RATE = 8_000

/** Half a second of silence, two seconds of tone, half a second of silence. */
function bell(): AudioData {
  const samples = new Float32Array(RATE * 3)
  for (let frame = RATE / 2; frame < RATE * 2.5; frame++)
    samples[frame] = 0.5 * Math.sin((frame / RATE) * 2 * Math.PI * 440)
  return { sampleRate: RATE, channels: [samples] }
}

let fs: FileSystem

type Report = {
  kept: { fromSeconds: number; seconds: number }
  edits: unknown[]
  fadeInSeconds: number
  fadeOutSeconds: number
  gainDb: number
  region: { from: number; to: number } | null
  comparing: boolean
  unsaved: boolean
  writable: boolean
}

const ok = async (name: string, input: unknown): Promise<Report> => {
  const result = await runAction(name, input)
  if (!result.ok) throw new Error(result.error)
  // `as`: every audio edit action answers `audio.get`'s report, which this suite reads.
  return result.data as Report
}

const fileSeconds = async (path: string) => {
  const read = readWav(await fs.read(path))
  return read ? durationOf(read) / 1_000_000 : null
}

beforeAll(() => {
  registerActions(AUDIO_ACTIONS)
  // The take editor asks for samples by the project URL the viewport plays them from.
  vi.stubGlobal('location', { origin: 'http://editor' })
})

beforeEach(() => {
  fs = memoryFileSystem({ [PATH]: encodeWav(bell()), 'Audio/Theme.mp3': 'ID3 not decodable here' })
  useProjectStore.setState({ fs, roles: {}, record: AUDIO_PROJECT })
  audioEdits.forget(PATH)
})

describe('sound actions', () => {
  it('describes a file before any edit', async () => {
    const report = await ok('audio.get', { path: PATH })
    expect(report.kept).toEqual({ fromSeconds: 0, seconds: 3 })
    expect(report.unsaved).toBe(false)
    expect(report.writable).toBe(true)
  })

  it('crops to a region as one undoable step', async () => {
    await ok('audio.select', { path: PATH, from: 1, to: 2 })
    const cropped = await ok('audio.crop', { path: PATH })
    expect(cropped.kept).toEqual({ fromSeconds: 1, seconds: 1 })
    expect(cropped.unsaved).toBe(true)
    const undone = await ok('audio.undo', { path: PATH })
    expect(undone.kept.seconds).toBe(3)
    expect(undone.unsaved).toBe(false)
  })

  it('refuses a crop with no region to crop to', async () => {
    const result = await runAction('audio.crop', { path: PATH })
    expect(result.ok).toBe(false)
  })

  it('trims the silence at both ends', async () => {
    const trimmed = await ok('audio.trimSilence', { path: PATH })
    expect(trimmed.kept.fromSeconds).toBeCloseTo(0.5, 2)
    expect(trimmed.kept.seconds).toBeCloseTo(2, 2)
  })

  it('fades over the region, else over a second', async () => {
    await ok('audio.fade', { path: PATH, edge: 'in' })
    await ok('audio.select', { path: PATH, from: 2, to: 2.5 })
    const faded = await ok('audio.fade', { path: PATH, edge: 'out' })
    expect(faded.fadeInSeconds).toBe(1)
    expect(faded.fadeOutSeconds).toBe(0.5)
  })

  it('normalises to the loudness asked for', async () => {
    const normalized = await ok('audio.normalize', { path: PATH, targetLufs: -20 })
    expect(normalized.edits).toEqual([{ kind: 'normalize', targetLufs: -20 }])
    expect(normalized.gainDb).not.toBe(0)
  })

  it('listens to the source in A/B without undoing anything', async () => {
    await ok('audio.normalize', { path: PATH })
    const comparing = await ok('audio.compare', { path: PATH })
    expect(comparing.comparing).toBe(true)
    expect(comparing.edits).toHaveLength(1)
  })

  it('writes the edited take over a wav, and starts again from it', async () => {
    await ok('audio.trimSilence', { path: PATH })
    const applied = await ok('audio.apply', { path: PATH })
    expect(await fileSeconds(PATH)).toBeCloseTo(2, 2)
    expect(applied.kept).toEqual({ fromSeconds: 0, seconds: applied.kept.seconds })
    expect(applied.unsaved).toBe(false)
    expect((await runAction('audio.undo', { path: PATH })).ok).toBe(true)
    expect((await ok('audio.get', { path: PATH })).kept.seconds).toBeCloseTo(2, 2)
  })

  it('saves a copy into the sounds folder, the source untouched', async () => {
    await ok('audio.select', { path: PATH, from: 0, to: 1 })
    await ok('audio.crop', { path: PATH })
    const result = await runAction('audio.saveAs', { path: PATH, name: 'Bell short' })
    expect(result).toMatchObject({ ok: true, data: { path: 'Audio/Bell short.wav' } })
    expect(await fileSeconds('Audio/Bell short.wav')).toBeCloseTo(1, 2)
    expect(await fileSeconds(PATH)).toBe(3)
  })

  it('never writes over a compressed file, which it cannot write back', async () => {
    const result = await runAction('audio.apply', { path: 'Audio/Theme.mp3' })
    expect(result.ok).toBe(false)
    expect(new TextDecoder().decode(await fs.read('Audio/Theme.mp3'))).toBe(
      'ID3 not decodable here',
    )
  })

  it('carries a take and its history to where its file moved', async () => {
    await ok('audio.fade', { path: PATH, edge: 'in' })
    audioEdits.move(PATH, 'Audio/Bells/Bell.wav')
    expect(audioEdits.isDirty('Audio/Bells/Bell.wav')).toBe(true)
    expect(audioEdits.held(PATH)).toBe(false)
  })

  it('refuses a file that is not a sound', async () => {
    const result = await runAction('audio.get', { path: 'Scenes/Main.scene.json' })
    expect(result.ok).toBe(false)
  })
})
