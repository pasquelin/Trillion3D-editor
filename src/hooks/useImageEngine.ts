import { useEffect, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import { attachEngine, engineAt } from '@/features/image/imageEngines'
import { layerById } from '@/engines/canvas/canvasState'
import { canvasEntryOf, useCanvases } from '@/stores/canvases'
import {
  canvasViewOf,
  chosenOf,
  cropFrameOf,
  filteringOf,
  selectionOf,
  toolOf,
  typingOf,
  useCanvasViews,
} from '@/stores/canvasViews'
import { engineToolOf } from '@/features/image/imageTools'

type Views = ReturnType<typeof useCanvasViews.getState>

/**
 * What the picture's session tells its engine, from `before` to `now` — everything at once when
 * there is no `before`. The tool before the brush: the engine tunes the brush for the tool armed.
 */
function pushSession(path: string, now: Views, before: Views | null): void {
  const engine = engineAt(path)
  if (!engine) return
  const changed = <T>(read: (state: Views, path: string) => T): T | undefined => {
    const value = read(now, path)
    return before && value === read(before, path) ? undefined : value
  }
  const view = changed(canvasViewOf)
  if (view) engine.setView(view)
  const selection = changed(selectionOf)
  if (selection !== undefined) engine.setSelection(selection)
  const tool = toolOf(now, path)
  const was = before && toolOf(before, path)
  // While a filter is being set the canvas only pans: a stroke, a move or a marquee would land
  // under a result that does not show it.
  const filtering = filteringOf(now, path) !== null
  const wasFiltering = before !== null && filteringOf(before, path) !== null
  if (!was || tool.armed !== was.armed || tool.sides !== was.sides || filtering !== wasFiltering) {
    const { tool: armed, selection: region, shape } = engineToolOf(filtering ? 'hand' : tool.armed)
    // The region group's three marquees are one engine tool drawing three shapes; the shapes
    // group's six, one tool drawing six.
    if (region) engine.setSelectionShape(region)
    if (shape) engine.setShape(shape, tool.sides)
    engine.setTool(armed)
  }
  if (!was || tool.selectionMode !== was.selectionMode) engine.setSelectionMode(tool.selectionMode)
  const { tolerance, contiguous, antiAlias, sampleAll } = tool
  if (
    !was ||
    tolerance !== was.tolerance ||
    contiguous !== was.contiguous ||
    antiAlias !== was.antiAlias ||
    sampleAll !== was.sampleAll
  )
    engine.setWand({ tolerance, contiguous, antiAlias, sampleAll })
  if (!was || tool.gradient !== was.gradient || tool.reverse !== was.reverse)
    engine.setGradient({ kind: tool.gradient, reverse: tool.reverse })
  if (!was || tool.strength !== was.strength) engine.setStrength(tool.strength)
  if (!was || tool.brush !== was.brush) engine.setBrush(tool.brush)
  if (!was || tool.background !== was.background) engine.setBackground(tool.background)
  // After the tool: a frame is held under the crop tool only.
  const frame = changed(cropFrameOf)
  if (frame !== undefined) engine.setCropFrame(frame)
  const chosenPath = changed((views, at) => chosenOf(views, at, 'paths'))
  if (chosenPath !== undefined) engine.setActivePath(chosenPath)
  const chosenSlice = changed((views, at) => chosenOf(views, at, 'slices'))
  if (chosenSlice !== undefined) engine.setActiveSlice(chosenSlice)
  // The caption being typed steps aside on the canvas: its field draws the words meanwhile. Told
  // every time, the engine keeping the same one: read against the stack, the caption typed changes
  // when its layer leaves, and `before` read against the same stack would not see it.
  engine.setEditingText(typingOf(now, path, canvasEntryOf(path)?.state))
}

/**
 * The engine of a picture's tab — ADS's `useImageDocumentEngine`, without its smart selection and
 * its comments: the picture's engine shown in the element `host` points at (`imageEngines.ts`
 * builds it, or moves it there when the file moved), and fed the stack, the view and the tool
 * from the stores. A new generation of the picture (its file read again) gets a new engine.
 */
export function useImageEngine(path: string, host: RefObject<HTMLDivElement | null>): void {
  const { i18n } = useTranslation()
  const generation = useCanvases(state => state.entries[path]?.generation ?? 0)
  const paintsMask = useCanvasViews(state => toolOf(state, path).paintsMask)
  // The mask is painted only while the active layer has one: otherwise the brush keeps to pixels.
  const onMask = useCanvases(state => {
    const held = state.entries[path]?.state
    return paintsMask && !!held && layerById(held, held.activeLayerId)?.mask !== undefined
  })

  // No undo: the engine outlives the tab's element, and goes when its picture is let go.
  useEffect(() => {
    if (host.current) attachEngine(path, host.current)
  }, [path, generation, host])

  // What the stores hold, pushed in: the engine never reads them back. The stack, the view, the
  // selection and the brush change on every frame of a drag, a pan or a slider, so they go
  // straight from the stores to the engine — the tab around them has nothing to draw again for
  // it. The generation is in each list, so a rebuilt engine is handed all of it at once.
  useEffect(() => {
    const stack = (held: ReturnType<typeof useCanvases.getState>) => held.entries[path]?.state
    const push = (state = stack(useCanvases.getState())) => {
      if (state) engineAt(path)?.apply(state)
    }
    push()
    return useCanvases.subscribe((now, before) => {
      if (stack(now) !== stack(before)) push(stack(now))
    })
  }, [path, generation])
  useEffect(() => {
    pushSession(path, useCanvasViews.getState(), null)
    return useCanvasViews.subscribe((now, before) => pushSession(path, now, before))
  }, [path, generation])
  useEffect(
    () => engineAt(path)?.setPaintTarget(onMask ? 'mask' : 'pixels'),
    [path, onMask, generation],
  )
  useEffect(() => engineAt(path)?.setLanguage(i18n.language), [path, i18n.language, generation])
}
