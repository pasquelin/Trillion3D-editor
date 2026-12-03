// @vitest-environment jsdom
import { act, renderHook } from '@/testing/library-fixtures'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { webGpu, webGpuLackingWgsl } from '@/testing/webGpu-fixtures'
import { usePreviewWorld } from './usePreviewWorld'

// The engine's own test of WebGPU answers for the engine loaded.
vi.mock('@/engine/loadEngine', async () => {
  const { engineAskingWebGpu } = await import('@/testing/webGpu-fixtures')
  return { loadEngine: async () => engineAskingWebGpu }
})

/** The observers made, told again when a test changes the canvas's size. */
const observed: (() => void)[] = []

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  vi.stubGlobal('navigator', { gpu: webGpu() })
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

  /** The hook of a page afresh in a browser whose WebGPU entry is `gpu` (none: absent): the
   *  engine's answer is kept once per page. */
  async function pageWith(gpu: object | undefined) {
    vi.resetModules()
    vi.stubGlobal('navigator', gpu ? { gpu } : {})
    return (await import('./usePreviewWorld')).usePreviewWorld
  }

  // The reason was remembered as said for the page's life: the log cleared, a preview opened
  // after said 'unsupported', and the log said nothing of why.
  it('says the engine’s reason again once the log was cleared', async () => {
    const usePreview = await pageWith(webGpuLackingWgsl())
    const { clearLog, useLogStore } = await import('@/stores/editor')
    const told = () => useLogStore.getState().entries.filter(entry => entry.text.includes('WGSL'))
    const { ref } = canvasOf()
    const { open } = worlds()
    renderHook(() => usePreview(ref, open, []))
    await flush()
    expect(told()).toHaveLength(1)

    clearLog()
    const after = renderHook(() => usePreview(ref, open, []))
    await flush()

    expect(after.result.current.status).toBe('unsupported')
    expect(told()).toHaveLength(1)
  })

  // Each preview mounted, and each change of what it shows, wrote the engine's reason again: on
  // such a browser the log filled with it and pushed every other entry out.
  it('says the engine’s reason once, however many previews start', async () => {
    const usePreview = await pageWith(webGpuLackingWgsl())
    const { useLogStore } = await import('@/stores/editor')
    const { ref } = canvasOf()
    const { open } = worlds()
    const first = renderHook(() => usePreview(ref, open, []))
    const second = renderHook(() => usePreview(ref, open, []))
    await flush()
    expect(first.result.current.status).toBe('unsupported')
    expect(second.result.current.status).toBe('unsupported')

    const told = useLogStore.getState().entries.filter(entry => entry.text.includes('WGSL'))
    expect(told).toHaveLength(1)
  })

  it('says so where the page has no WebGPU, and opens nothing', async () => {
    const usePreview = await pageWith(undefined)
    const { ref } = canvasOf()
    const { open } = worlds()
    const view = renderHook(() => usePreview(ref, open, []))
    await flush()
    expect(open).not.toHaveBeenCalled()
    expect(view.result.current.status).toBe('unsupported')
  })

  // WebGPU offered and an adapter granted, but a shader language the engine's programs need more
  // of: the world was opened, and the engine's refusal came out as a failure with no word of WebGPU.
  it('says so where the browser offers WebGPU the engine cannot compile for', async () => {
    const usePreview = await pageWith(webGpuLackingWgsl())
    const { ref } = canvasOf()
    const { open } = worlds()
    const view = renderHook(() => usePreview(ref, open, []))
    await flush()
    expect(open).not.toHaveBeenCalled()
    expect(view.result.current.status).toBe('unsupported')
  })
})
