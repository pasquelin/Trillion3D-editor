// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { StrictMode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { BorrowedViewport, SceneViewport } from '@/engine/viewport'
import { currentViewport, setOwnedView, setViewportStatus } from '@/engine/viewportRegistry'
import { openDocument, setDocumentsApi } from '@/features/shell/documents'
import { useEditorStore } from '@/stores/editor'
import { SCENE_DOCUMENT } from '@/stores/level'
import { documentsCentre, SCENE } from '@/testing/documentsCentre-fixtures'
import { act, render, renderHook } from '@/testing/library-fixtures'
import { useEditedTab } from './frontDocument'
import { useBorrowedViewport } from './useViewport'

const SEQUENCE = 'Sequences/Intro.seq.json'
const TAB = `levelSequence:${SEQUENCE}`

/** A view as the actions and the looking it follows read it. */
const fakeView = () => ({
  onRenderSize: () => () => undefined,
  setLens: vi.fn(),
  setFollowing: vi.fn(),
  setPilot: vi.fn(),
  setProjection: vi.fn(),
  setDrawn: vi.fn(),
  dispose: vi.fn(),
})

/** The scene's own view, mounted, lending its world to whatever asks: `made` holds what it lent. */
function sceneView() {
  const made: ReturnType<typeof fakeView>[] = []
  const scene = {
    ...fakeView(),
    addView: vi.fn(() => {
      const view = fakeView()
      made.push(view)
      return view
    }),
  }
  // `as`: the members of the scene's view a borrowed one reads.
  setOwnedView(SCENE_DOCUMENT, 'ready', scene as unknown as SceneViewport)
  return { scene, made }
}

const canvas = { current: document.createElement('canvas') }

/** The commit over: the view is added once React's mounting settled. */
const settled = () => act(async () => {})

afterEach(() => {
  setDocumentsApi(null)
  setOwnedView(SCENE_DOCUMENT, 'closed')
  setViewportStatus('closed')
  useEditedTab.setState({ id: null })
  useEditorStore.setState({ piloting: null, following: false })
})

describe('a view borrowing the scene’s world', () => {
  it('waits for the scene’s own view, and says why it cannot start where that one cannot', () => {
    setOwnedView(SCENE_DOCUMENT, 'failed')

    const { result } = renderHook(() => useBorrowedViewport(canvas, TAB, true))

    expect(result.current).toMatchObject({ viewport: null, status: 'failed' })
  })

  it('is the view the actions reach while its tab is the edited one, and gives it back', async () => {
    const { scene, made } = sceneView()
    // `as`: the members of the scene's view the actions' registry reads.
    act(() => setViewportStatus('ready', scene as unknown as BorrowedViewport))
    const { result, unmount } = renderHook(() => useBorrowedViewport(canvas, TAB, true))
    await settled()
    expect(scene.addView).toHaveBeenCalledTimes(1)
    expect(currentViewport()).toBe(scene)

    act(() => useEditedTab.setState({ id: TAB }))
    expect(currentViewport()).toBe(result.current.viewport)
    expect(result.current.viewport).toBe(made[0])

    unmount()
    expect(made[0]?.dispose).toHaveBeenCalled()
    expect(currentViewport()).toBe(scene)
  })

  // A hidden tab stays in the page: its view would be drawn on every frame of the world.
  it('is drawn only while its tab is on screen', async () => {
    const { made } = sceneView()
    const { rerender } = renderHook(
      ({ seen }: { seen: boolean }) => useBorrowedViewport(canvas, TAB, seen),
      { initialProps: { seen: true } },
    )
    await settled()
    expect(made[0]?.setDrawn).toHaveBeenLastCalledWith(true)

    rerender({ seen: false })
    expect(made[0]?.setDrawn).toHaveBeenLastCalledWith(false)

    rerender({ seen: true })
    expect(made[0]?.setDrawn).toHaveBeenLastCalledWith(true)
  })

  // React's second mount in development unmounts it first, its tab still open in front.
  it('stays the edited tab while its tab is open, and is no longer once the tab is closed', () => {
    sceneView()
    const dock = documentsCentre([['level', SCENE]])
    openDocument('levelSequence', SEQUENCE)
    useEditedTab.setState({ id: TAB })
    function Borrowing() {
      useBorrowedViewport(canvas, TAB, true)
      return null
    }
    const { unmount } = render(
      <StrictMode>
        <Borrowing />
      </StrictMode>,
    )
    expect(useEditedTab.getState().id).toBe(TAB)

    const tab = dock.getPanel(TAB)
    if (tab) dock.removePanel(tab)
    unmount()

    expect(useEditedTab.getState().id).toBeNull()
  })

  // The engine's view removed while it opens gives up its canvas after the next one took it.
  it('adds one view to its canvas under React’s second mount in development', async () => {
    const { scene, made } = sceneView()
    function Borrowing() {
      useBorrowedViewport(canvas, TAB, true)
      return null
    }
    const { unmount } = render(
      <StrictMode>
        <Borrowing />
      </StrictMode>,
    )
    await settled()

    expect(scene.addView).toHaveBeenCalledTimes(1)
    unmount()
    expect(made[0]?.dispose).toHaveBeenCalledTimes(1)
  })

  // Two views of one scene side by side: the one the actions reach carries the actor alone.
  it('pilots only while it is the view the actions reach, and follows as every view does', async () => {
    useEditorStore.setState({ piloting: 'crane', following: true })
    const { made } = sceneView()
    renderHook(() => useBorrowedViewport(canvas, TAB, true))
    await settled()
    const view = made[0]
    expect(view?.setPilot).toHaveBeenLastCalledWith(null)
    expect(view?.setFollowing).toHaveBeenLastCalledWith(true)

    act(() => useEditedTab.setState({ id: TAB }))

    expect(view?.setPilot).toHaveBeenLastCalledWith('crane')
  })
})
