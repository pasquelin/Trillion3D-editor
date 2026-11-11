// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { createElement, Profiler } from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor, tipOf } from '@/testing/library-fixtures'
import { registerActions, runAction } from '@/core/actions/registry'
import { DEFAULT_BRUSH } from '@/engines/canvas/brush'
import { pixelLayer } from '@/engines/canvas/canvasState'
import { documentId, useFrontDocument } from '@/features/shell/documents'
import { i18n } from '@/i18n/i18n'
import { canvasEntryOf, forgetCanvas, isCanvasDirty, useCanvases } from '@/stores/canvases'
import { useCanvasViews } from '@/stores/canvasViews'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { stubOffscreenCanvas } from '@/testing/offscreenCanvas-fixtures'
import { IMAGE_ACTIONS } from '../actions'
import { picture } from '../canvasHost-fixtures'
import { PICTURE, resetPictures, showPicture } from './imagePanels-fixtures'
import { ImageEditor } from './ImageEditor'

/**
 * What the tab pushes into its engine, which jsdom cannot build: counted, never drawn — and the
 * background colours it was told, in order.
 */
const pushed = vi.hoisted(() => {
  const backgrounds: number[] = []
  return { views: 0, brushes: 0, backgrounds }
})
const fakeEngine = vi.hoisted(() => {
  const nothing = (): void => undefined
  const counted = (key: 'views' | 'brushes') => (): void => {
    pushed[key] += 1
  }
  const told = (color: number): void => void pushed.backgrounds.push(color)
  const answers: Record<string, unknown> = {
    setView: counted('views'),
    setBrush: counted('brushes'),
    setBackground: told,
  }
  return new Proxy({}, { get: (_, key) => (typeof key === 'string' && answers[key]) || nothing })
})
vi.mock('../imageEngines', () => ({ attachEngine: () => undefined, engineAt: () => fakeEngine }))

/**
 * The tool column drawn — it draws again whenever the tab around it does — and the options bar, each
 * by its name: the zoom bar is a toolbar too.
 */
const columns = vi.hoisted(() => ({ drawn: 0, options: 0 }))
vi.mock('@/components/Toolbar/Toolbar', async real => {
  const { Toolbar } = await real<typeof import('@/components/Toolbar/Toolbar')>()
  const { i18n } = await import('@/i18n/i18n')
  return {
    Toolbar: (props: Parameters<typeof Toolbar>[0]) => {
      if (props.label === i18n.t('imageTools.tools')) columns.drawn += 1
      if (props.label === i18n.t('imageTools.options')) columns.options += 1
      return createElement(Toolbar, props)
    },
  }
})

beforeEach(() => {
  resetPictures()
  pushed.views = 0
  pushed.brushes = 0
})

/** The tab drawn once, and every count started from there. */
function shown(): { renders: () => number } {
  showPicture([pixelLayer('bg', 'Fond')], 'bg')
  let renders = 0
  render(
    <Profiler id="tab" onRender={() => (renders += 1)}>
      <ImageEditor path={PICTURE} />
    </Profiler>,
  )
  renders = 0
  pushed.views = 0
  pushed.brushes = 0
  pushed.backgrounds = []
  columns.drawn = 0
  return { renders: () => renders }
}

describe('the picture’s tab while the view moves', () => {
  it('pushes every frame of a pan to the engine without drawing the tab again', () => {
    const tab = shown()

    // Sixty frames of a pan: the scale stands still, so nothing the tab shows changes. Before the
    // engine was fed from the stores directly, each frame drew the whole tab again — 60 of 60.
    for (let frame = 1; frame <= 60; frame += 1)
      act(() => useCanvasViews.getState().setViewport(PICTURE, { x: frame, y: 0, scale: 1 }))

    expect(pushed.views).toBe(60)
    expect(tab.renders()).toBe(0)
  })

  // A wheel or a pinch zooms up to sixty times a second: only the zoom bar's readout follows.
  it('draws only the zoom bar again on every step of a zoom', () => {
    shown()

    for (let frame = 1; frame <= 60; frame += 1)
      act(() =>
        useCanvasViews.getState().setViewport(PICTURE, { x: 0, y: 0, scale: 1 + frame / 10 }),
      )

    expect(pushed.views).toBe(60)
    expect(columns.drawn).toBe(0)
    expect(document.body.textContent).toContain('700')
  })

  // A size slider dragged steps the brush on every move: the options bar follows, the column not.
  it('pushes every step of the brush to the engine without drawing the tool column again', () => {
    shown()

    for (let size = 1; size <= 20; size += 1)
      act(() => useCanvasViews.getState().setBrush(PICTURE, { ...DEFAULT_BRUSH, size }))

    expect(pushed.brushes).toBe(20)
    expect(columns.drawn).toBe(0)
  })

  // The colour lives in the hand beside the brush's settings: the bar reads none of it.
  it('draws the options bar again for its own settings only, not for a colour dragged', () => {
    act(() => useCanvasViews.getState().setTool(PICTURE, 'brush'))
    shown()
    columns.options = 0

    for (let color = 1; color <= 20; color += 1)
      act(() => useCanvasViews.getState().setColor(PICTURE, 'foreground', color))
    expect(columns.options).toBe(0)

    act(() => useCanvasViews.getState().setBrush(PICTURE, { ...DEFAULT_BRUSH, size: 80 }))
    expect(columns.options).toBe(1)
  })
})

// An agent's colour reaches the engine of a tab out of sight: Dockview keeps a tab's React tree
// mounted behind the one in front, and the tab hears every change of its session. A stroke or a
// clear by call then lays the background the engine holds, with no colour of its own to pass.
describe('the picture’s tab behind another', () => {
  it('hands its engine a new background colour all the same', () => {
    shown()
    act(() => useFrontDocument.setState({ id: documentId('image', 'Textures/Other.png') }))

    act(() => useCanvasViews.getState().setColor(PICTURE, 'background', 0x123456))

    expect(pushed.backgrounds).toEqual([0x123456])
  })
})

describe('a picture past the largest side, in its tab', () => {
  const BIG = 'Textures/Big.png'

  beforeAll(() => registerActions(IMAGE_ACTIONS))

  beforeEach(() => {
    stubOffscreenCanvas()
    useProjectStore.setState({ fs: memoryFileSystem({ [BIG]: picture(2100, 50) }), roles: {} })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    forgetCanvas(BIG)
  })

  it('says its size and offers to open it reduced, which holds it so, unsaved', async () => {
    render(<ImageEditor path={BIG} />)

    const said = i18n.t('image.tooLarge', { width: 2100, height: 50, max: 2048 })
    await waitFor(() => expect(document.body.textContent).toContain(said))
    const reduce = screen.getByRole('button', { name: i18n.t('image.reduce', { max: 2048 }) })
    expect(tipOf(reduce)).toBe(i18n.t('image.reduceHint', { max: 2048 }))

    fireEvent.click(reduce)

    await waitFor(() =>
      expect(canvasEntryOf(BIG)?.state).toMatchObject({ width: 2048, height: 49 }),
    )
    expect(isCanvasDirty(useCanvases.getState(), BIG)).toBe(true)
    expect(document.body.textContent).not.toContain(said)
  })

  it('shows the picture an agent opened reduced while the tab said it could not', async () => {
    render(<ImageEditor path={BIG} />)
    const said = i18n.t('image.tooLarge', { width: 2100, height: 50, max: 2048 })
    await waitFor(() => expect(document.body.textContent).toContain(said))

    await act(async () => {
      await runAction('image.open', { path: BIG, reduce: true }, 'mcp')
    })

    expect(document.body.textContent).not.toContain(said)
  })
})
