import { afterEach, describe, expect, it } from 'vitest'
import type { Viewport } from './viewport'
import {
  requireViewport,
  setViewportStatus,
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
  afterEach(() => setViewportStatus('closed'))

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

  it('waits for a level that is open but not mounted yet, and refuses with no level', () => {
    expect(viewportUnavailable(true)).toBeNull()
    expect(viewportUnavailable(false)).toBe('No scene is open')
  })
})
