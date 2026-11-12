// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Viewport } from '@/engine/viewport'
import { emptyLevel } from '@/model/factory'
import { emptySequence } from '@/model/sequence'
import { composeSequence } from '@/runtime/sequenceCompose'
import { createSequenceVoices } from '@/runtime/sequenceVoice'
import { useLogStore } from '@/stores/editor'
import { createSequencePreview } from './sequencePreview'

vi.mock('@/runtime/sequenceVoice', async importOriginal => ({
  ...(await importOriginal<typeof import('@/runtime/sequenceVoice')>()),
  createSequenceVoices: vi.fn(() => ({ voice: vi.fn(), keepOnly: vi.fn(), stopAll: vi.fn() })),
}))

/** The clock and the ears of a world at rest, which the sounds of a sequence keep the pace of. */
const still = {
  clock: { paused: false, timeDilation: 1, onChange: () => () => undefined },
  listener: { volume: 1, paused: false, timeScale: 1 },
}

describe('a sequence previewed in the viewport', () => {
  beforeEach(() => useLogStore.setState({ entries: [] }))

  // Every other viewport preview tells it there: a person and an agent (`log.read`) both read it.
  it('tells a sound it cannot play in the Output Log', async () => {
    const sequence = {
      playing: false,
      time: 0,
      play: vi.fn(),
      pause: vi.fn(),
      seek: vi.fn(),
      dispose: vi.fn(),
      onFinished: () => () => undefined,
    }
    const viewport = {
      engine: {
        camera: { perspective: () => ({}) },
        animation: { sequence: async () => sequence },
      },
      world: {
        scene: {},
        camera: {},
        beforeFrame: () => () => undefined,
        invalidate: vi.fn(),
        ...still,
      },
      objectOf: () => null,
      spawnPreview: () => () => undefined,
      markers: () => [],
      setGameView: vi.fn(),
    }
    // `as`: the members of a viewport a preview uses.
    createSequencePreview(viewport as unknown as Viewport).show({
      composed: composeSequence(emptySequence('custom', 'level'), () => null),
      time: 0,
      level: emptyLevel('Test'),
      lockCuts: false,
      playing: false,
      fromEngine: false,
      onFailed: vi.fn(),
      onHead: vi.fn(),
      onEnd: vi.fn(),
    })
    await new Promise<void>(done => setTimeout(done, 50))
    const warn = vi.mocked(createSequenceVoices).mock.calls[0]?.[2]

    warn?.('Audio/Rain.ogg could not be played')

    expect(useLogStore.getState().entries[0]).toMatchObject({
      level: 'warn',
      text: 'Audio/Rain.ogg could not be played',
    })
  })

  it('stops playback and says why once, when the sequence cannot be made', async () => {
    const viewport = {
      engine: {
        camera: { perspective: () => ({}) },
        animation: {
          sequence: async () => {
            throw new Error('refused')
          },
        },
      },
      world: {
        scene: {},
        camera: {},
        beforeFrame: () => () => undefined,
        invalidate: vi.fn(),
        ...still,
      },
      objectOf: () => null,
      spawnPreview: () => () => undefined,
      markers: () => [],
      setGameView: vi.fn(),
    }
    const onFailed = vi.fn()
    // `as`: the members of a viewport a preview uses.
    const preview = createSequencePreview(viewport as unknown as Viewport)
    const frame = {
      composed: composeSequence(emptySequence('custom', 'level'), () => null),
      time: 0,
      level: emptyLevel('Test'),
      lockCuts: false,
      playing: true,
      fromEngine: false,
      onFailed,
      onHead: vi.fn(),
      onEnd: vi.fn(),
    }
    preview.show(frame)
    await new Promise<void>(done => setTimeout(done, 50))
    preview.show(frame)
    await new Promise<void>(done => setTimeout(done, 50))

    expect(onFailed).toHaveBeenCalledOnce()
    expect(useLogStore.getState().entries.filter(one => one.text.includes('refused'))).toHaveLength(
      1,
    )
  })

  it('writes a sequence just made once at its head, even where it already stands', async () => {
    const sequence = {
      playing: false,
      time: 0,
      play: vi.fn(),
      pause: vi.fn(),
      seek: vi.fn(),
      dispose: vi.fn(),
      onFinished: () => () => undefined,
    }
    const viewport = {
      engine: {
        camera: { perspective: () => ({}) },
        animation: { sequence: async () => sequence },
      },
      world: {
        scene: {},
        camera: {},
        beforeFrame: () => () => undefined,
        invalidate: vi.fn(),
        ...still,
      },
      objectOf: () => null,
      spawnPreview: () => () => undefined,
      markers: () => [],
      setGameView: vi.fn(),
    }
    // `as`: the members of a viewport a preview uses.
    const preview = createSequencePreview(viewport as unknown as Viewport)
    preview.show({
      composed: composeSequence(emptySequence('custom', 'level'), () => null),
      time: 0,
      level: emptyLevel('Test'),
      lockCuts: false,
      playing: false,
      fromEngine: false,
      onFailed: vi.fn(),
      onHead: vi.fn(),
      onEnd: vi.fn(),
    })
    await new Promise<void>(done => setTimeout(done, 50))

    // The engine's sequence writes nothing when it is made: only a seek does.
    expect(sequence.seek).toHaveBeenCalledWith(0)
  })
})
