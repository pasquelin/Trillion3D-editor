// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { act, render, renderHook } from '@/testing/library-fixtures'
import { StrictMode, useEffect } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ModelSummary } from '@shared/domain/model'
import { useLazyPreviews } from './useLazyPreviews'

/** Ported from AI Desktop Studio's `useLazyPreviews.test.tsx`, on the in-page service. */
const asked: string[] = []
const answers: Record<string, string> = {}

vi.mock('@/services/generation', () => ({
  generation: {
    provider: {
      modelPreviews: (assetIds: readonly string[]) => {
        asked.push(...assetIds)
        return Promise.resolve(
          Object.fromEntries(assetIds.filter(id => answers[id]).map(id => [id, answers[id]])),
        )
      },
    },
  },
}))

const model = (id: string, over: Partial<ModelSummary> = {}): ModelSummary => ({
  id,
  name: id,
  family: 'image',
  runsOn: 'scenario',
  capabilities: ['txt2img'],
  tags: [],
  previewAssetId: `asset_${id}`,
  ...over,
})

beforeEach(() => {
  asked.length = 0
  for (const key of Object.keys(answers)) delete answers[key]
  vi.useFakeTimers()
})

afterEach(() => vi.useRealTimers())

describe('the pictures a list needs', () => {
  /**
   * 🛑 The remainder used to be kept back "for the next window", and no such window was ever
   * armed: past the cap the ids sat asked-for and unasked, and those rows kept an empty plate.
   */
  it('asks for every one it was given, past the cap the endpoint sets', () => {
    const many = Array.from({ length: 130 }, (_, at) => model(`m${at}`))
    const { result } = renderHook(() => useLazyPreviews())

    act(() => result.current.resolveFor(many))
    act(() => void vi.advanceTimersByTime(500))

    expect(asked).toHaveLength(many.length)
  })

  /**
   * 🛑 An instance that outlives its teardown keeps its refs — StrictMode and HMR both do it: the
   * cancelled window left a handle that read as armed, so the list that came back asked for
   * nothing and kept every plate empty.
   */
  it('asks again after a teardown cancelled the window it had armed', () => {
    const many = [model('a'), model('b')]
    // Armed from an EFFECT, so the window is already open when StrictMode tears the instance
    // down — asked for after the mount, nothing would be in flight to cancel.
    function Probe() {
      const { resolveFor } = useLazyPreviews()
      useEffect(() => resolveFor(many), [resolveFor])
      return null
    }
    render(
      <StrictMode>
        <Probe />
      </StrictMode>,
    )

    act(() => void vi.advanceTimersByTime(500))

    expect(asked).toEqual(['asset_a', 'asset_b'])
  })

  // A model carrying its own thumbnail costs no round trip: the picture is already in the listing.
  it('leaves alone what already carries its picture', () => {
    const held = model('a', { thumbnail: 'https://held/a.png' })
    const { result } = renderHook(() => useLazyPreviews())

    act(() => result.current.resolveFor([held]))
    act(() => void vi.advanceTimersByTime(500))

    expect(asked).toEqual([])
    expect(result.current.pictureOf(held)).toBe('https://held/a.png')
  })

  it('pictures a model by its example once the service answered', async () => {
    answers.asset_a = 'https://signed/a.png'
    const { result } = renderHook(() => useLazyPreviews())

    act(() => result.current.resolveFor([model('a')]))
    await act(async () => {
      vi.advanceTimersByTime(500)
      await Promise.resolve()
    })

    expect(result.current.pictureOf(model('a'))).toBe('https://signed/a.png')
  })
})
