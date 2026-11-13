// @vitest-environment jsdom
import '@/testing/setup-fixtures'
// The engine's runtime loaded first: `loadEngine` answers it from then on, as on the page.
import '@/testing/engine-fixtures'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { ownedView, watchViewport } from '@/engine/viewportRegistry'
import { emptyLevel } from '@/model/factory'
import type { Vec3 } from '@/model/level'
import { openLevel, SCENE_DOCUMENT } from '@/stores/level'
import { renderHook, waitFor } from '@/testing/library-fixtures'
import { useViewport } from './useViewport'

// The engine's settings schema is a file the dev server serves, which no suite runs.
vi.mock('@/engine/engineSchema', async importOriginal => ({
  ...(await importOriginal<typeof import('@/engine/engineSchema')>()),
  loadEngineSchema: () => new Promise(() => undefined),
}))

beforeAll(() => {
  // The view starts where the browser has WebGPU; the engine finds no adapter in this one, as in
  // jsdom, and draws nothing.
  Object.defineProperty(navigator, 'gpu', { value: {}, configurable: true })
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
})

afterEach(() => {
  document.body.replaceChildren()
})

describe('the scene’s own view', () => {
  // Lent before, a sequence's view opened after a reload where the engine's first eye stands.
  it('is lent to other views once its eye stands where the scene was saved', async () => {
    const saved: { position: Vec3; target: Vec3 } = { position: [4, 3, 8], target: [0, 1, 0] }
    openLevel('Scenes/Main.scene.json', { ...emptyLevel('Main'), editorCamera: saved })
    let lentAt: unknown = null
    const stop = watchViewport(() => {
      const owned = ownedView(SCENE_DOCUMENT)
      if (lentAt === null && owned.status === 'ready') lentAt = owned.viewport?.cameraPose()
    })
    const holder = document.createElement('div')
    const canvas = { current: document.createElement('canvas') }
    holder.append(canvas.current)
    document.body.append(holder)

    const { unmount } = renderHook(() => useViewport(canvas, SCENE_DOCUMENT))
    await waitFor(() => expect(lentAt).not.toBeNull())

    expect(lentAt).toEqual(saved)
    stop()
    unmount()
  })
})
