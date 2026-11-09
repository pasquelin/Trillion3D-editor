import { TRANSPARENCY_CHECKER } from '@/components/styles'
import { cn } from '@/helpers/cn'
import { useEffect, useMemo, useReducer, useRef, type PointerEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { EDITOR_FONTS } from '@shared/domain/font'
import type { UiBoxes, UiElement } from '@shared/domain/ui'
import {
  clampCanvasScale,
  toDocument,
  WHEEL_PER_DOUBLING,
  zoomCanvasAt,
} from '@/engines/canvas/viewport'
import { updateUiElement } from '@/engines/gui/guiCommands'
import { pickFrom } from '@/helpers/selection'
import { createCanvasUiMeasure } from '@/runtime/ui/canvasUiMeasure'
import { createDomUiRenderer } from '@/runtime/ui/domUiRenderer'
import { loadUiFonts } from '@/runtime/ui/uiFonts'
import { layoutOf } from '@/runtime/ui/uiLayout'
import { createUiPictures } from '@/runtime/ui/uiPictures'
import { NO_UI_VALUES, type UiRenderPort } from '@/runtime/ui/uiRenderPort'
import { createUiRuler } from '@/runtime/ui/uiRuler'
import { elementById, flattened, parentOf } from '@/runtime/ui/uiTree'
import { guiOf, runGuiCommand, selectInGui, useGuis } from '@/stores/gui'
import { guiHostOf, guiViewportOf, useGuiViews } from '@/stores/guiViews'
import { useProjectStore } from '@/stores/project'
import { projectUrl, startProjectUrls } from '@/vfs/projectUrls'
import { holdGuiBoxes } from './guiBoxes'
import { GuiSelectionFrame } from './GuiSelectionFrame'
import { fitGuiToPanel } from './guiView'

/** Screen pixels a press travels before it is a drag rather than a click. */
const DRAG_SLACK = 3

type Drag = { id: string; x: number; y: number; from: { x: number; y: number }; moved: boolean }

/** Only a child its parent places FREELY moves by its offset: a stack or a grid lays it out. */
function movable(root: UiElement, element: UiElement): boolean {
  const parent = parentOf(root, element.id)
  return parent !== null && parent.type !== 'stack' && parent.type !== 'grid' && !element.locked
}

/**
 * The page an interface is drawn on, and the one place a pointer meets it — ADS's `GuiStage`.
 *
 * React mounts `domUiRenderer` and pushes frames at it; the renderer knows nothing of React.
 * What is on screen answers no gesture either: the overlay is pointer-transparent and every hit
 * goes through `pick`, which reads the boxes the solver computed.
 *
 * Web differences: the wheel is a native, non-passive listener (Ctrl and ⌘ + wheel would zoom the
 * whole page otherwise); pictures and faces are fetched from the project and `public/fonts/`; and
 * a left drag moves a freely placed element by its offset, one ⌘Z per drag.
 */
export function GuiStage({ documentId }: { documentId: string }) {
  const { t } = useTranslation()
  const host = useRef<HTMLDivElement>(null)
  const page = useRef<HTMLDivElement>(null)
  const renderer = useRef<UiRenderPort | null>(null)
  const drag = useRef<Drag | null>(null)
  // A picture decoded or a face landed: the layout is solved again with what is now known.
  const [arrived, landed] = useReducer((count: number) => count + 1, 0)
  const revision = useProjectStore(state => state.filesRevision)

  const ui = useGuis(state => guiOf(state, documentId).document)
  const selectedIds = useGuis(state => guiOf(state, documentId).selectedIds)
  const viewport = useGuiViews(state => guiViewportOf(state, documentId))

  // The pictures' URLs name the project: one opened since starts the cache afresh.
  const project = useProjectStore(state => state.record?.id)
  const pictures = useMemo(
    () =>
      createUiPictures(
        window.document,
        async path => {
          await startProjectUrls()
          return projectUrl(path, project)
        },
        landed,
      ),
    [project],
  )
  // One ruler per stage: a 2D context is cheap to hold and dear to make on every layout.
  const measure = useMemo(
    () => createCanvasUiMeasure(createUiRuler(window.document), pictures.sizeOf),
    [pictures],
  )
  // On `root` and `design` rather than on the document: a binding edited would otherwise
  // re-solve the whole layout for nothing.
  const boxes: UiBoxes = useMemo(
    () => layoutOf(ui.root, ui.design, measure),
    // `arrived`: a picture or a face that landed changes what the measure answers.
    [ui.root, ui.design, measure, arrived],
  )

  useEffect(() => {
    void loadUiFonts(window.document, EDITOR_FONTS).then(landed)
  }, [])

  // A file replaced under the same path is fetched again, its new bytes drawn.
  useEffect(() => {
    pictures.reset()
    landed()
  }, [pictures, revision])

  useEffect(() => {
    const observed = host.current
    if (!observed) return

    const observer = new ResizeObserver(() => {
      const first = guiHostOf(useGuiViews.getState(), documentId).width === 0
      useGuiViews.getState().setHost(documentId, {
        width: observed.clientWidth,
        height: observed.clientHeight,
      })
      // Framed the first time the panel has a size: a 1920-wide page opened at scale 1 shows its
      // top-left corner and nothing else.
      if (first) fitGuiToPanel(documentId)
    })
    observer.observe(observed)
    return () => observer.disconnect()
  }, [documentId])

  useEffect(() => {
    const into = page.current
    if (!into) return

    const made = createDomUiRenderer({
      host: into,
      assets: pictures.assets,
      picking: { skipLocked: true },
    })
    renderer.current = made

    return () => {
      renderer.current = null
      made.dispose()
    }
  }, [pictures])

  useEffect(() => {
    holdGuiBoxes(documentId, boxes)
    pictures.want(ui)
    renderer.current?.resize(ui.design)
    renderer.current?.draw([
      { ui: documentId, document: ui, boxes, values: NO_UI_VALUES, order: 0 },
    ])
  }, [documentId, ui, boxes, pictures])

  // Not React's `onWheel`, which is passive: a plain wheel here pans, and must not scroll the page.
  useEffect(() => {
    const node = host.current
    if (!node) return
    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      const frame = node.getBoundingClientRect()
      // 🛑 Off the STORE, not off the render closure: wheel events outrun React's commits.
      const views = useGuiViews.getState()
      const held = guiViewportOf(views, documentId)

      if (event.ctrlKey || event.metaKey) {
        const anchor = { x: event.clientX - frame.left, y: event.clientY - frame.top }
        const scale = clampCanvasScale(held.scale * Math.exp(-event.deltaY / WHEEL_PER_DOUBLING))
        views.setViewport(documentId, zoomCanvasAt(held, scale, anchor))
        return
      }

      views.setViewport(documentId, {
        ...held,
        x: held.x - event.deltaX,
        y: held.y - event.deltaY,
      })
    }
    node.addEventListener('wheel', onWheel, { passive: false })
    return () => node.removeEventListener('wheel', onWheel)
  }, [documentId])

  const onPointerDown = (event: PointerEvent<HTMLDivElement>): void => {
    // The middle button pans, as it does next door. A right press selects what it is on, as in
    // ADS: the pointer names an element whichever button pressed it.
    if (event.button === 1) return

    const frame = host.current?.getBoundingClientRect()
    if (!frame) return

    const point = toDocument(viewport, {
      x: event.clientX - frame.left,
      y: event.clientY - frame.top,
    })
    const hit = renderer.current?.pick(point) ?? null
    if (!hit) return selectInGui(documentId, [])

    // Through `pickFrom`, so ⇧ and ⌘ mean here exactly what they mean in the outliner — the
    // order it extends over is the paint order, which is what the eye reads on the page.
    const picked = pickFrom(
      flattened(ui.root).map(element => element.id),
      selectedIds.at(-1),
      hit.element,
      event,
    )
    selectInGui(documentId, picked.ids, picked.mode)

    const element = elementById(ui.root, hit.element)
    // Only the left button drags: a right press has selected, and stops there.
    if (event.button !== 0) return
    if (!element || picked.mode !== 'replace' || !movable(ui.root, element)) return
    // Held by the stage, so a drag that leaves it still lands.
    try {
      event.currentTarget.setPointerCapture(event.pointerId)
    } catch {
      // A pointer the browser does not track (a synthetic one) cannot be held: the drag goes on.
    }
    drag.current = {
      id: element.id,
      x: event.clientX,
      y: event.clientY,
      from: element.place.offset,
      moved: false,
    }
  }

  const onPointerMove = (event: PointerEvent<HTMLDivElement>): void => {
    const held = drag.current
    if (!held) return
    const dx = event.clientX - held.x
    const dy = event.clientY - held.y
    if (!held.moved && Math.hypot(dx, dy) < DRAG_SLACK) return
    held.moved = true

    const element = elementById(guiOf(useGuis.getState(), documentId).document.root, held.id)
    if (!element) return
    const offset = {
      x: Math.round(held.from.x + dx / viewport.scale),
      y: Math.round(held.from.y + dy / viewport.scale),
    }
    // One id for the whole drag: the store merges every frame of it into one ⌘Z.
    runGuiCommand(
      documentId,
      updateUiElement(held.id, 'place.offset', { ...element, place: { ...element.place, offset } }),
      true,
    )
  }

  const onPointerUp = (): void => {
    drag.current = null
  }

  return (
    // Left to right in every language, as a game draws it: its elements and the viewport's numbers
    // count from the left. Laid out from the right, Arabic put the page off to the side.
    <div
      ref={host}
      dir="ltr"
      data-sc="section:gui.stage"
      role="presentation"
      aria-label={t('gui.stage')}
      className="bg-panel relative min-h-0 flex-1 overflow-hidden"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      {/* The page, moved and scaled as one: the renderer poses design pixels inside it and
          knows nothing of the zoom. */}
      <div
        ref={page}
        data-sc="section:gui.page"
        className={cn(TRANSPARENCY_CHECKER, 'absolute origin-top-left')}
        style={{
          width: ui.design.width,
          height: ui.design.height,
          // The squares keep their size on screen, as the page is scaled with its zoom.
          backgroundSize: `${16 / viewport.scale}px ${16 / viewport.scale}px`,
          transform: `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.scale})`,
        }}
      />
      <GuiSelectionFrame boxes={boxes} selectedIds={selectedIds} viewport={viewport} />
    </div>
  )
}
