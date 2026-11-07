// @vitest-environment jsdom
import { act, renderHook } from '@/testing/library-fixtures'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { usePreviewWorld } from './usePreviewWorld'

vi.mock('@/engine/loadEngine', () => ({ loadEngine: async () => ({}) }))

/** The observers made, told again when a test changes the canvas's size. */
const observed: (() => void)[] = []

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  vi.stubGlobal('navigator', { gpu: {} })
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(private readonly told: () => void) {}
      observe() {
        observed.push(this.told)
        this.told()
      }
      disconnect() {}
    },
  )
})

afterEach(() => {
  observed.length = 0
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

/**
 * A canvas in the page whose size the test sets, as a dock laying a tab out or putting it behind,
 * behind one ref for the hook's life, as a component's `useRef` is.
 */
function canvasOf() {
  const canvas = document.createElement('canvas')
  document.body.append(canvas)
  let size = 300
  Object.defineProperty(canvas, 'clientWidth', { get: () => size })
  Object.defineProperty(canvas, 'clientHeight', { get: () => size })
  return {
    ref: { current: canvas },
    sized: async (next: number) => {
      size = next
      await act(async () => observed.forEach(told => told()))
    },
  }
}

const flush = () => act(async () => undefined)

function worlds() {
  const made: { resize: () => void; dispose: () => void }[] = []
  const open = vi.fn(() => {
    const world = { resize: vi.fn(), dispose: vi.fn() }
    made.push(world)
    return world
  })
  return { made, open }
}

describe('a preview tab’s world', () => {
  it('opens once the canvas has a size, never on one still being laid out', async () => {
    const { ref, sized } = canvasOf()
    await sized(0)
    const { open } = worlds()
    const view = renderHook(() => usePreviewWorld(ref, open, []))
    await flush()
    expect(open).not.toHaveBeenCalled()
    expect(view.result.current.status).toBe('starting')

    await sized(300)
    expect(open).toHaveBeenCalledTimes(1)
    expect(view.result.current.status).toBe('ready')
    await sized(400)
    expect(open).toHaveBeenCalledTimes(1)
  })

  it('gives its world back when the tab stays behind, and opens another shown again', async () => {
    const { ref, sized } = canvasOf()
    const { made, open } = worlds()
    const view = renderHook(() => usePreviewWorld(ref, open, []))
    await flush()
    const [first] = made

    await sized(0)
    await act(async () => vi.advanceTimersByTime(5_000))
    expect(first?.dispose).not.toHaveBeenCalled()
    await sized(300)
    await act(async () => vi.advanceTimersByTime(20_000))
    expect(first?.dispose).not.toHaveBeenCalled()

    await sized(0)
    await act(async () => vi.advanceTimersByTime(10_000))
    expect(first?.dispose).toHaveBeenCalledTimes(1)
    expect(view.result.current.preview).toBeNull()

    await sized(300)
    expect(open).toHaveBeenCalledTimes(2)
    view.unmount()
    expect(made[1]?.dispose).toHaveBeenCalledTimes(1)
  })

  it('says so where the page has no WebGPU, and opens nothing', async () => {
    vi.stubGlobal('navigator', {})
    const { ref } = canvasOf()
    const { open } = worlds()
    const view = renderHook(() => usePreviewWorld(ref, open, []))
    await flush()
    expect(open).not.toHaveBeenCalled()
    expect(view.result.current.status).toBe('unsupported')
  })
})
