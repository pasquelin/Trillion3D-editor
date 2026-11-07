// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Viewport } from '@/engine/viewport'
import { createSequenceSounds } from '@/runtime/sequenceAudio'
import { useLogStore } from '@/stores/editor'
import { createSequencePreview } from './sequencePreview'

vi.mock('@/runtime/sequenceAudio', () => ({ createSequenceSounds: vi.fn() }))

describe('a sequence previewed in the viewport', () => {
  beforeEach(() => useLogStore.setState({ entries: [] }))

  // Every other viewport preview tells it there: a person and an agent (`log.read`) both read it.
  it('tells a sound it cannot play in the Output Log', () => {
    const viewport = {
      engine: { camera: { perspective: () => ({}) } },
      world: { beforeFrame: () => () => undefined },
    }
    // `as`: the preview reads these two of a viewport until it is shown a frame.
    createSequencePreview(viewport as unknown as Viewport)
    const warn = vi.mocked(createSequenceSounds).mock.calls[0]?.[2]

    warn?.('Audio/Rain.ogg could not be played')

    expect(useLogStore.getState().entries[0]).toMatchObject({
      level: 'warn',
      text: 'Audio/Rain.ogg could not be played',
    })
  })
})
