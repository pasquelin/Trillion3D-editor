import { z } from 'zod'
import { defineAction, type ActionDef } from '@/core/actions/registry'
import { isEmptySelection, type CanvasSelection } from '@/engines/canvas/canvasSelection'
import {
  combineSelections,
  invertSelection,
  SELECTION_MODES,
  translateSelection,
  wholeSelection,
} from '@/engines/canvas/selectionOps'
import { filteringOf, selectionOf, toolOf, useCanvasViews } from '@/stores/canvasViews'
import { noProject } from '@/stores/project'
import {
  COORDINATE,
  engineOf,
  LAYER_ID,
  layerOf,
  openPathOf,
  POINT,
  report,
  SIDE,
  stackOf,
  WAND,
  withPath,
} from './actionSupport'
import { cleared, selectionRefusal, throwRefusal } from './layerRules'

/**
 * The selection as agents drive it — the region group of the tool column (its marquees and its
 * magic wand) and Edit's Select All, Deselect and Invert. A selection bounds what the brush, the
 * eraser and the bucket reach. It is session state, as in ADS: how one is looking at the picture,
 * not an edit of it — ⌘Z does not give a marquee back, and none is saved.
 */

const SELECT = withPath({
  shape: z.enum(['rectangle', 'ellipse', 'lasso']),
  x: COORDINATE.optional(),
  y: COORDINATE.optional(),
  width: SIDE.optional(),
  height: SIDE.optional(),
  points: z.array(POINT).max(10_000).optional(),
  mode: z.enum(SELECTION_MODES).optional(),
})

type Select = z.infer<typeof SELECT>

/** What a call draws, as the engine's own selection. */
function drawn(
  shape: Select['shape'],
  given: Omit<Select, 'path' | 'shape' | 'mode'>,
): CanvasSelection {
  if (shape === 'lasso') {
    if (!given.points || given.points.length < 3)
      throw new Error('A lasso needs points: at least three, in picture pixels')
    return { kind: 'lasso', points: given.points }
  }
  const { x, y, width, height } = given
  if (x === undefined || y === undefined || width === undefined || height === undefined)
    throw new Error(`A ${shape} needs x, y, width and height, in picture pixels`)
  return { kind: shape === 'rectangle' ? 'rect' : 'ellipse', rect: { x, y, width, height } }
}

/** Writes the selection of a picture, read back as image.get reads it. */
async function selected(path: string, selection: CanvasSelection) {
  useCanvasViews
    .getState()
    .setSelection(path, selection && isEmptySelection(selection) ? null : selection)
  return report(path)
}

/** The selection's outline moved by dx, dy: `image.moveSelection`, and the arrows over one. */
export const movedSelection = (path: string, selection: CanvasSelection, dx: number, dy: number) =>
  selected(path, translateSelection(selection, dx, dy))

export const SELECTION_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'image.select',
    title: 'actions.image.select',
    description: `Selects a region of a picture, in picture pixels — a rectangle or an ellipse (x, y, width, height of its box) or a lasso (points, closed on the first) — and how it meets the selection already there: replace (default), add, subtract, intersect (${SELECTION_MODES.join(', ')}). The brush, the eraser and the bucket then stay inside it. Not an undo step.`,
    input: SELECT,
    risk: 'read',
    unavailable: noProject,
    run: async ({ path, shape, mode = 'replace', ...given }) => {
      const chosen = (await engineOf(path)).at()
      const { width, height } = stackOf(chosen)
      const base = selectionOf(useCanvasViews.getState(), chosen)
      return selected(chosen, combineSelections(base, drawn(shape, given), mode, { width, height }))
    },
  }),
  defineAction({
    name: 'image.selectColor',
    title: 'actions.image.selectColor',
    description: `Selects by colour, as the magic wand does: on a layer of a picture (default the active one), read as it shows there (placed under its groups, its mask applied; a locked layer is read too), the pixels whose colour is within tolerance of the one at x, y (picture pixels) on each channel, alpha included — with contiguous only those reached from that point through such pixels, side by side, else every one of the layer. Beyond the layer counts as transparent. It meets the selection already there by mode: replace (default), add, subtract, intersect. Default tolerance and contiguous: the tab’s wand (image.setTool; at first 32 and true). Refused on a group or an adjustment layer. Returns what image.get returns — selection, the box of what is selected, null when nothing is. Not an undo step.`,
    input: withPath({
      layerId: LAYER_ID,
      x: COORDINATE,
      y: COORDINATE,
      ...WAND,
      mode: z.enum(SELECTION_MODES).optional(),
    }),
    risk: 'read',
    unavailable: noProject,
    run: async ({ path, layerId, x, y, tolerance, contiguous, mode = 'replace' }) => {
      const { host, at } = await engineOf(path)
      const chosen = at()
      const layer = layerOf(chosen, layerId)
      const { width, height } = stackOf(chosen)
      if (x < 0 || y < 0 || x >= width || y >= height)
        throw new Error(`${x}, ${y} is off the picture, which is ${width} × ${height} pixels`)
      const views = useCanvasViews.getState()
      const wand = toolOf(views, chosen)
      const region = host.wandRegion(
        layer.id,
        { x, y },
        tolerance ?? wand.tolerance,
        contiguous ?? wand.contiguous,
      )
      if (typeof region === 'string') throwRefusal(region, layer)
      const base = selectionOf(views, chosen)
      return selected(chosen, combineSelections(base, region, mode, { width, height }))
    },
  }),
  defineAction({
    name: 'image.selectAll',
    title: 'actions.image.selectAll',
    description: 'Selects the whole of a picture (⌘A in its tab). Not an undo step.',
    input: withPath({}),
    risk: 'read',
    unavailable: noProject,
    run: async ({ path }) => {
      const chosen = (await engineOf(path)).at()
      const { width, height } = stackOf(chosen)
      return selected(chosen, wholeSelection({ width, height }))
    },
  }),
  defineAction({
    name: 'image.deselect',
    title: 'actions.image.deselect',
    description:
      'Drops the selection of a picture, and the crop frame when one is drawn (Esc in its tab): the brush reaches the whole layer again. While a filter is being set (image.showFilter), lets go of that filter alone, as image.cancelFilter does, and keeps the selection it was cut to. Not an undo step.',
    input: withPath({}),
    risk: 'read',
    unavailable: noProject,
    run: ({ path }) => {
      const chosen = openPathOf(path)
      const views = useCanvasViews.getState()
      // Esc takes off what is on top first: the filter being set over its selection.
      if (filteringOf(views, chosen)) {
        views.setFiltering(chosen, null)
        return report(chosen)
      }
      views.setCropFrame(chosen, null)
      return selected(chosen, null)
    },
  }),
  defineAction({
    name: 'image.invertSelection',
    title: 'actions.image.invertSelection',
    description:
      'Swaps what is selected in a picture for what is not (⇧⌘I in its tab). Refused with nothing selected. Not an undo step.',
    input: withPath({}),
    risk: 'read',
    unavailable: noProject,
    run: async ({ path }) => {
      const chosen = (await engineOf(path)).at()
      const { width, height } = cleared('invertSelection', chosen, stackOf(chosen)).state
      return selected(
        chosen,
        invertSelection(selectionOf(useCanvasViews.getState(), chosen), { width, height }),
      )
    },
  }),
  defineAction({
    name: 'image.moveSelection',
    title: 'actions.image.moveSelection',
    description:
      'Moves the selection of a picture by dx, dy picture pixels — its outline, not the pixels inside it (the arrows with a selection tool armed; ⇧ moves 10). Not an undo step.',
    input: withPath({ dx: COORDINATE, dy: COORDINATE }),
    risk: 'read',
    unavailable: noProject,
    run: async ({ path, dx, dy }) => {
      const chosen = (await engineOf(path)).at()
      throwRefusal(selectionRefusal(chosen), null)
      return movedSelection(chosen, selectionOf(useCanvasViews.getState(), chosen), dx, dy)
    },
  }),
]
