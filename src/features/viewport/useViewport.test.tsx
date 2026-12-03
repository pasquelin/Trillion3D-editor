// @vitest-environment jsdom
import '@/testing/setup-fixtures'
// The engine's runtime loaded first: `loadEngine` answers it from then on, as on the page.
import '@/testing/engine-fixtures'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { mergedSettings, writtenOn } from '@/engine/engineSettings'
import { ownedView, watchViewport } from '@/engine/viewportRegistry'
import { attachViewportAnimation } from '@/features/animation/viewportAnimation'
import { attachViewportEffects } from '@/features/particles/viewportEffects'
import { emptyLevel } from '@/model/factory'
import type { Vec3 } from '@/model/level'
import {
  closeLevelDocuments,
  modelDocumentKey,
  openLevel,
  parkLevelDocument,
  SCENE_DOCUMENT,
  showLevelDocument,
} from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { act, renderHook, waitFor } from '@/testing/library-fixtures'
import { parsedProject } from '@/testing/project-fixtures'
import { webGpu, webGpuLackingWgsl } from '@/testing/webGpu-fixtures'
import { useBorrowedViewport, useViewport } from './useViewport'

// The engine's settings schema is a file the dev server serves, which no suite runs.
vi.mock('@/engine/engineSchema', async importOriginal => ({
  ...(await importOriginal<typeof import('@/engine/engineSchema')>()),
  loadEngineSchema: () => new Promise(() => undefined),
}))

/** What lets the scene's models' animation go, heard. */
const animation = vi.hoisted(() => ({ detach: vi.fn() }))
vi.mock('@/features/animation/viewportAnimation', async importOriginal => ({
  ...(await importOriginal<typeof import('@/features/animation/viewportAnimation')>()),
  attachViewportAnimation: vi.fn(() => animation.detach),
}))

/** What lets the scene's particle effects go, heard. */
const effects = vi.hoisted(() => ({ detach: vi.fn() }))
vi.mock('@/features/particles/viewportEffects', () => ({
  attachViewportEffects: vi.fn(() => effects.detach),
}))

/** A canvas of the page, inside what holds it: what a tab's view mounts on. */
function canvasInPage(): HTMLCanvasElement {
  const holder = document.createElement('div')
  const canvas = document.createElement('canvas')
  holder.append(canvas)
  document.body.append(holder)
  return canvas
}

beforeAll(() => {
  // The view starts where the engine says the browser has WebGPU; the adapter of this one grants
  // no device, as in jsdom, and the engine draws nothing.
  Object.defineProperty(navigator, 'gpu', { value: webGpu(), configurable: true })
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
})

afterEach(() => {
  document.body.replaceChildren()
  closeLevelDocuments()
  animation.detach.mockClear()
  effects.detach.mockClear()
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

describe('the scene’s effects and models animated', () => {
  // A sequence's tab showing the scene in one group, a model's tab edited in another: the scene's
  // effects and animation were let go, frozen in the sequence's view, its Skeletal Animation tracks
  // stopped.
  it('play on while a sequence’s view of its world is seen, the scene not edited', async () => {
    openLevel('Scenes/Main.scene.json', emptyLevel('Main'))
    const canvas = { current: canvasInPage() }
    const { unmount } = renderHook(() => useViewport(canvas, SCENE_DOCUMENT))
    await waitFor(() => expect(attachViewportAnimation).toHaveBeenCalled())
    expect(attachViewportEffects).toHaveBeenCalled()
    const scene = ownedView(SCENE_DOCUMENT).viewport
    if (!scene) throw new Error('the scene’s own view')
    const view = scene.addView(canvasInPage(), () => undefined)
    // Drawn as its tab says, at once (`useBorrowedViewport`).
    act(() => view.setDrawn(true))
    const model = modelDocumentKey('Models/Crate.glb')

    act(() => {
      parkLevelDocument(model, 'Models/Crate.glb', emptyLevel('Crate'))
      showLevelDocument(model)
    })
    expect(animation.detach).not.toHaveBeenCalled()
    expect(effects.detach).not.toHaveBeenCalled()
    act(() => view.setDrawn(false))
    expect(animation.detach).toHaveBeenCalledOnce()
    expect(effects.detach).toHaveBeenCalledOnce()

    view.dispose()
    unmount()
  })

  // A sequence's tab mounting hidden — a layout restored, another group in front — while a model is
  // edited: its view was seen until its tab said otherwise, every animator and effect of the scene
  // built, then dropped a pass later.
  it('build nothing for a sequence’s view that mounts hidden', async () => {
    openLevel('Scenes/Main.scene.json', emptyLevel('Main'))
    const canvas = { current: canvasInPage() }
    const { unmount } = renderHook(() => useViewport(canvas, SCENE_DOCUMENT))
    await waitFor(() => expect(attachViewportAnimation).toHaveBeenCalled())
    const model = modelDocumentKey('Models/Crate.glb')
    act(() => {
      parkLevelDocument(model, 'Models/Crate.glb', emptyLevel('Crate'))
      showLevelDocument(model)
    })
    const built = () =>
      [attachViewportAnimation, attachViewportEffects].map(one => vi.mocked(one).mock.calls.length)
    const before = built()

    const tab = 'levelSequence:Sequences/Intro.seq.json'
    const into = { current: canvasInPage() }
    const hidden = renderHook(() => useBorrowedViewport(into, tab, false))
    expect(hidden.result.current.viewport).not.toBeNull()
    expect(built()).toEqual(before)

    hidden.unmount()
    unmount()
  })
})

describe('the scene’s own world', () => {
  // Its project let go even when the test fails: the next ones open with none.
  afterEach(() => useProjectStore.setState({ project: null }))

  // Prepared with the project's and the scene's settings (`prepareEngineAtStart`), it was made at
  // the engine's defaults, the project's preset written later: programs compiled for nothing.
  it('is made with the options its preparation was asked with, its settings noted as written', async () => {
    const project = { ...parsedProject(), engine: { quality: { preset: 'fine' } } }
    useProjectStore.setState({ project })
    const level = emptyLevel('Main')
    openLevel('Scenes/Main.scene.json', level)
    const canvas = { current: canvasInPage() }
    const { unmount } = renderHook(() => useViewport(canvas, SCENE_DOCUMENT))
    await waitFor(() => expect(ownedView(SCENE_DOCUMENT).viewport).not.toBeNull())
    const world = ownedView(SCENE_DOCUMENT).viewport?.world
    if (!world) throw new Error('the scene’s own world')

    expect(world.quality.preset).toBe('fine')
    // What its settings, followed, compare with: nothing to write again.
    expect(writtenOn(world)).toEqual(mergedSettings(project, level))

    unmount()
  })
})

describe('a view where the engine cannot draw with WebGPU', () => {
  /** A page afresh in a browser whose WebGPU entry is `gpu` (none: absent): the engine's answer is
   *  kept once per page. */
  async function pageWith(gpu: object | undefined) {
    vi.resetModules()
    if (gpu) Object.defineProperty(navigator, 'gpu', { value: gpu, configurable: true })
    else Reflect.deleteProperty(navigator, 'gpu')
    await import('@/testing/engine-fixtures')
    const views = await import('./useViewport')
    const registry = await import('@/engine/viewportRegistry')
    const levels = await import('@/stores/level')
    const previews = await import('@/hooks/usePreviewWorld')
    const log = await import('@/stores/editor')
    return { ...views, ...registry, ...levels, ...previews, ...log }
  }

  afterAll(() => {
    Object.defineProperty(navigator, 'gpu', { value: webGpu(), configurable: true })
  })

  // A model's tab opened then closed: its view was still listed, unable to start, for good.
  it('is no longer listed once its tab goes', async () => {
    const page = await pageWith(undefined)
    const model = page.modelDocumentKey('Models/Crate.glb')
    const canvas = { current: canvasInPage() }
    const { unmount } = renderHook(() => page.useViewport(canvas, model))
    await waitFor(() => expect(page.ownedView(model).status).toBe('unsupported'))

    unmount()

    expect(page.ownedView(model).status).toBe('closed')
  })

  // A model's tab opened then closed while the engine was asked, its answer failing after: the
  // failure was told over the 'closed' its going wrote, and a view with no tab stayed listed.
  it('is no longer listed once its tab goes before its engine fails', async () => {
    let fail: ((error: Error) => void) | undefined
    const page = await pageWith({
      ...webGpu(),
      requestAdapter: () =>
        new Promise((_granted, failed) => {
          fail = failed
        }),
    })
    const model = page.modelDocumentKey('Models/Crate.glb')
    const canvas = { current: canvasInPage() }
    const { unmount } = renderHook(() => page.useViewport(canvas, model))
    await waitFor(() => expect(fail).toBeDefined())

    unmount()
    await act(async () => fail?.(new Error('the GPU process restarted')))

    expect(page.ownedView(model).status).toBe('closed')
  })

  // The engine's reason is a fact of the page, not of one view: a scene's view and a preview each
  // said it, under its own source.
  it('says the engine’s reason once between a scene’s view and a preview', async () => {
    const page = await pageWith(webGpuLackingWgsl())
    page.clearLog()
    page.openLevel('Scenes/Main.scene.json', emptyLevel('Main'))
    const sceneCanvas = { current: canvasInPage() }
    const previewCanvas = { current: canvasInPage() }
    const open = () => ({ resize() {}, dispose() {} })
    const scene = renderHook(() => page.useViewport(sceneCanvas, page.SCENE_DOCUMENT))
    const preview = renderHook(() => page.usePreviewWorld(previewCanvas, open, []))
    await waitFor(() => expect(scene.result.current.status).toBe('unsupported'))
    await waitFor(() => expect(preview.result.current.status).toBe('unsupported'))

    const told = page.useLogStore.getState().entries.filter(entry => entry.text.includes('WGSL'))
    expect(told).toHaveLength(1)

    scene.unmount()
    preview.unmount()
    page.closeLevelDocuments()
  })

  // WebGPU offered and an adapter granted, but a shader language the engine's programs need more
  // of: the view started, and the engine's refusal came out as a failure with no word of WebGPU.
  it('says so where the browser offers WebGPU the engine cannot compile for', async () => {
    const page = await pageWith(webGpuLackingWgsl())
    page.openLevel('Scenes/Main.scene.json', emptyLevel('Main'))
    const canvas = { current: canvasInPage() }
    const { result, unmount } = renderHook(() => page.useViewport(canvas, page.SCENE_DOCUMENT))
    await waitFor(() => expect(result.current.status).toBe('unsupported'))
    expect(page.ownedView(page.SCENE_DOCUMENT)).toMatchObject({ status: 'unsupported' })
    expect(result.current.viewport).toBeNull()

    unmount()
    page.closeLevelDocuments()
  })
})
