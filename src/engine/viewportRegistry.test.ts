import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SceneViewport, Viewport } from './viewport'
import {
  requireLevelView,
  requireViewport,
  setOwnedView,
  setViewportStatus,
  START_LIMIT_MS,
  START_WAIT_MS,
  viewportUnavailable,
  watchViewport,
} from './viewportRegistry'

// The registry hands the viewport over and listens to its drawn size: that much stands for one.
let resize = () => {}
const viewport = {
  onRenderSize: (listener: () => void) => {
    resize = listener
    return () => {}
  },
} as Viewport

describe('the viewport registry', () => {
  afterEach(() => {
    setViewportStatus('closed')
    setOwnedView('scene', 'closed')
    vi.useRealTimers()
  })

  it('makes a call wait while the viewport starts, then answers with it', async () => {
    setViewportStatus('starting')
    const asked = requireViewport()
    setViewportStatus('ready', viewport)
    await expect(asked).resolves.toBe(viewport)
  })

  it('refuses at once, with the reason, when the viewport cannot start', async () => {
    setViewportStatus('unsupported')
    expect(viewportUnavailable(true)).toMatch(/WebGPU/)
    await expect(requireViewport()).rejects.toThrow(/WebGPU/)
  })

  it('tells its watchers when the viewport comes, when its image changes size, and when it goes', () => {
    let heard = 0
    const stop = watchViewport(() => heard++)
    setViewportStatus('ready', viewport)
    resize()
    setViewportStatus('closed')
    stop()
    setViewportStatus('ready', viewport)
    expect(heard).toBe(3)
  })

  // It waited on the view the actions reach: a sequence's stage standing, it answered at once,
  // finding the scene's own view not there yet.
  it('makes a read of the level’s world wait while that level’s own view starts', async () => {
    // `as`: a view only handed back here.
    const own = { onRenderSize: () => () => undefined } as unknown as SceneViewport
    setOwnedView('scene', 'starting')
    setViewportStatus('ready', viewport)

    const asked = requireLevelView('scene')
    // It stands a moment later, as a tab's world does.
    await new Promise(resolve => setTimeout(resolve, 0))
    setOwnedView('scene', 'ready', own)

    await expect(asked).resolves.toBe(own)
  })

  // The grace given while its tab mounted ran on once it started: the call failed mid-start.
  it('waits for the level’s own view past the mount grace once it starts', async () => {
    vi.useFakeTimers()
    // `as`: a view only handed back here.
    const own = { onRenderSize: () => () => undefined } as unknown as SceneViewport
    const asked = requireLevelView('scene')
    const answer = asked.then(
      () => 'resolved',
      () => 'rejected',
    )

    await vi.advanceTimersByTimeAsync(1000)
    setOwnedView('scene', 'starting')
    await vi.advanceTimersByTimeAsync(10_000)
    setOwnedView('scene', 'ready', own)

    expect(await answer).toBe('resolved')
  })

  // A view that never finished starting held the call, and what it listened to, for ever; let go,
  // it was said not open, its tab standing there.
  it('answers a call waiting on a view that never finishes starting, saying it still starts', async () => {
    vi.useFakeTimers()
    setOwnedView('scene', 'starting')
    let answer = ''
    requireLevelView('scene').catch((error: unknown) => (answer = String(error)))

    await vi.advanceTimersByTimeAsync(START_LIMIT_MS)

    // The limit it waited, said as the constant holds it: one changed, the words follow.
    expect(answer).toContain(`still starting after ${START_LIMIT_MS / 1000} s`)
  })

  // A view that never finished starting — its tab behind another — held an agent's call for ever.
  it('answers a call waiting on a viewport that never finishes starting, saying why', async () => {
    vi.useFakeTimers()
    setViewportStatus('starting')
    let answer = ''
    requireViewport().catch((error: unknown) => (answer = String(error)))

    await vi.advanceTimersByTimeAsync(START_WAIT_MS)

    expect(answer).toContain(`still starting after ${START_WAIT_MS / 1000} s`)
    expect(answer).toContain('editor.showDocument')
  })

  it('says, once its grace is over, that no viewport is shown and what to open', async () => {
    vi.useFakeTimers()
    let answer = ''
    requireViewport().catch((error: unknown) => (answer = String(error)))

    await vi.advanceTimersByTimeAsync(START_WAIT_MS)

    expect(answer).toContain('No viewport is shown')
    expect(answer).toContain('level.open')
  })

  it('waits for a level that is open but not mounted yet, and refuses with no level', () => {
    expect(viewportUnavailable(true)).toBeNull()
    expect(viewportUnavailable(false)).toBe('No scene is open')
  })
})
