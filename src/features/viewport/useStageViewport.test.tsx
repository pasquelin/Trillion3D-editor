// @vitest-environment jsdom
import '@/testing/setup-fixtures'
// The engine's runtime loaded first: `loadEngine` answers it from then on, as on the page.
import '@/testing/engine-fixtures'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { act as runAct } from '@/core/actions/registry'
import type { ViewportEvents } from '@/engine/viewport'
import { currentViewport, ownedView, setViewportStatus } from '@/engine/viewportRegistry'
import { NOTHING_ISOLATED } from '@/engines/scene/isolation'
import { stageLevel } from '@/features/sequenceEditor/workingScene'
import { useEditorStore } from '@/stores/editor'
import { openDocument, setDocumentsApi } from '@/features/shell/documents'
import { emptyLevel } from '@/model/factory'
import {
  closeLevelDocuments,
  modelDocumentKey,
  parkLevelDocument,
  SCENE_DOCUMENT,
  showLevelDocument,
  useLevelStore,
} from '@/stores/level'
import { documentsCentre } from '@/testing/documentsCentre-fixtures'
import { act, renderHook, waitFor } from '@/testing/library-fixtures'
import { webGpu, webGpuLackingWgsl } from '@/testing/webGpu-fixtures'
import { followFrontTab, useEditedTab } from './frontDocument'
import { useStageViewport } from './useViewport'

/** What the last world made was told to hear: its clicks among them. */
const told = vi.hoisted(() => {
  const heard: { events: ViewportEvents | null } = { events: null }
  return heard
})

vi.mock('@/engine/viewport', async importOriginal => {
  const original = await importOriginal<typeof import('@/engine/viewport')>()
  return {
    ...original,
    createViewport: (...args: Parameters<typeof original.createViewport>) => {
      told.events = args[3]
      return original.createViewport(...args)
    },
  }
})

// What a click asks of the actions, heard as it is run.
vi.mock('@/core/actions/registry', async importOriginal => {
  const original = await importOriginal<typeof import('@/core/actions/registry')>()
  return { ...original, act: vi.fn(original.act) }
})

// The engine's settings schema is a file the dev server serves, which no suite runs.
vi.mock('@/engine/engineSchema', async importOriginal => ({
  ...(await importOriginal<typeof import('@/engine/engineSchema')>()),
  loadEngineSchema: () => new Promise(() => undefined),
}))

const SEQUENCE = 'Sequences/Film.seq.json'
const TAB = `levelSequence:${SEQUENCE}`
const MODEL = 'Models/Hero.glb'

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
  useEditedTab.setState({ id: null })
  setViewportStatus('closed')
  setDocumentsApi(null)
  closeLevelDocuments()
  useEditorStore.setState({ gridVisible: true, mode: 'select', isolation: NOTHING_ISOLATED })
})

/** A canvas of the page, inside what holds it: what a tab's view mounts on. */
function canvasInPage() {
  const holder = document.createElement('div')
  const canvas = document.createElement('canvas')
  holder.append(canvas)
  document.body.append(holder)
  return { current: canvas }
}

/** A stage mounted for the tab, drawing a new empty scene's sky, once it stands. */
async function staged(seen = true) {
  const level = stageLevel()
  const canvas = canvasInPage()
  const hook = renderHook(
    ({ drawn }: { drawn: boolean }) => useStageViewport(canvas, TAB, drawn, level),
    { initialProps: { drawn: seen } },
  )
  await waitFor(() => expect(hook.result.current.status).toBe('ready'))
  const stage = hook.result.current.viewport
  if (!stage) throw new Error('The stage stands with no view')
  return { ...hook, level, stage }
}

describe('a sequence’s own stage', () => {
  it('is a world of its own, drawing a new scene’s sky from where its eye stands', async () => {
    const { level, stage, unmount } = await staged()

    expect(ownedView(SCENE_DOCUMENT).viewport).toBeNull()
    expect(stage.cameraPose()).toEqual(level.editorCamera)
    unmount()
  })

  // The empty template's air with no sun of its own, nor fog: black under the horizon it looks at.
  it('draws the engine’s own sky, as a new scene does, with its sun', async () => {
    const { stage, unmount } = await staged()

    expect(stage.world.scene.sky).toEqual(emptyLevel('New').settings.sky)
    expect(stage.skyState()).toMatchObject({ enabled: true, parts: { sun: {}, skyLight: {} } })
    unmount()
  })

  it('is the view the actions reach while its tab is the edited one, and gives it back', async () => {
    const { stage, unmount } = await staged()
    expect(currentViewport()).toBeNull()

    act(() => useEditedTab.setState({ id: TAB }))
    expect(currentViewport()).toBe(stage)

    unmount()
    expect(currentViewport()).toBeNull()
  })

  // Through the tabs, as the person brings it forward: with no scene open, a model edited beside
  // it is left behind — nothing of it acted on from the stage, its tools gone with it.
  it('is the view the actions reach once its tab comes forward, a model alone open', async () => {
    const model = modelDocumentKey(MODEL)
    parkLevelDocument(model, MODEL, emptyLevel('Hero'))
    showLevelDocument(model)
    useEditorStore.setState({ mode: 'sculpt' })
    const stop = followFrontTab()
    documentsCentre([['model', MODEL]])
    const { stage, unmount } = await staged()

    act(() => openDocument('levelSequence', SEQUENCE))

    expect(useEditedTab.getState().id).toBe(TAB)
    expect(currentViewport()).toBe(stage)
    expect(useLevelStore.getState()).toMatchObject({ document: SCENE_DOCUMENT, level: null })
    expect(useEditorStore.getState().mode).toBe('select')
    stop()
    unmount()
  })

  // An isolation is the scene's way of looking: taken on the stage, it put its lights out.
  it('takes none of the scene’s isolation', async () => {
    const { stage, unmount } = await staged()
    const isolated = vi.spyOn(stage, 'setIsolation')

    act(() => useEditorStore.setState({ isolation: { only: new Set(), hidden: new Set() } }))

    expect(isolated).not.toHaveBeenCalled()
    unmount()
  })

  // Said with no sequence, it let go of the pick of the one the Sequence editor shows, if any.
  it('lets go of its own sequence’s pick on a click on nothing', async () => {
    const { unmount } = await staged()

    told.events?.onPick(null, false)

    expect(runAct).toHaveBeenLastCalledWith(
      'levelSequence.selectSpawn',
      { path: SEQUENCE, actorId: null },
      'ui',
    )
    unmount()
  })

  // A hidden tab stays in the page: its world would be drawn on every frame.
  it('is drawn only while its tab is on screen', async () => {
    const { stage, rerender, unmount } = await staged()
    expect(stage.world.maxFrameRate).toBe(Number.POSITIVE_INFINITY)

    rerender({ drawn: false })
    expect(stage.world.maxFrameRate).toBe(Number.MIN_VALUE)

    rerender({ drawn: true })
    expect(stage.world.maxFrameRate).toBe(Number.POSITIVE_INFINITY)
    unmount()
  })

  // Its tab closed: the world goes, and nothing of the editor reaches what is left of it.
  it('lets its world go with the tab, hearing the editor no more', async () => {
    const { stage, unmount } = await staged()
    const goes = vi.spyOn(stage.world, 'dispose')
    const grid = vi.spyOn(stage, 'setGridVisible')

    unmount()
    act(() => useEditorStore.setState({ gridVisible: false }))

    expect(goes).toHaveBeenCalledOnce()
    expect(grid).not.toHaveBeenCalled()
  })
})

describe('a sequence’s own stage where the engine cannot draw with WebGPU', () => {
  afterAll(() => {
    Object.defineProperty(navigator, 'gpu', { value: webGpu(), configurable: true })
  })

  // WebGPU offered and an adapter granted, but a shader language the engine's programs need more
  // of: the stage started, and the engine's refusal came out as a failure with no word of WebGPU.
  it('says so, and stands no world', async () => {
    // A page afresh: the engine's answer is kept once per page.
    vi.resetModules()
    Object.defineProperty(navigator, 'gpu', { value: webGpuLackingWgsl(), configurable: true })
    await import('@/testing/engine-fixtures')
    const { useStageViewport: useStage } = await import('./useViewport')
    const canvas = canvasInPage()
    const level = stageLevel()
    const { result, unmount } = renderHook(() => useStage(canvas, TAB, true, level))

    await waitFor(() => expect(result.current.status).toBe('unsupported'))
    expect(result.current.viewport).toBeNull()
    unmount()
  })
})
