import { z } from 'zod'
import { defineAction, type ActionDef } from '@/core/actions/registry'
import { defined } from '@shared/guards'
import { isEmptySelection, type CanvasSelection } from '@/engines/canvas/canvasSelection'
import {
  DEFAULT_MODIFY,
  MAX_REFINE,
  MIN_REFINE,
  REFINEMENTS,
  refineSelection,
} from '@/engines/canvas/selectionRefine'
import type { WandOptions } from '@/engines/canvas/wand'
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
  BRUSH,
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
import { canvasHost } from './canvasHosts'
import { cleared, selectionRefusal, throwRefusal } from './layerRules'

/**
 * The selection as agents drive it — the region group of the tool column (its marquees, its magic
 * wand and its quick selection), Edit's Select All, Deselect and Invert, and Image › Modify the
 * selection (feather, expand, contract, smooth, border, grow, similar). A selection bounds what the brush, the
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
export async function selected(path: string, selection: CanvasSelection) {
  useCanvasViews
    .getState()
    .setSelection(path, selection && isEmptySelection(selection) ? null : selection)
  return report(path)
}

/** The selection's outline moved by dx, dy: `image.moveSelection`, and the arrows over one. */
export const movedSelection = (path: string, selection: CanvasSelection, dx: number, dy: number) =>
  selected(path, translateSelection(selection, dx, dy))

/** The tab's wand with what a call names laid over it. */
function wandOf(path: string, given: Partial<WandOptions>): WandOptions {
  const { tolerance, contiguous, antiAlias, sampleAll } = toolOf(useCanvasViews.getState(), path)
  return { tolerance, contiguous, antiAlias, sampleAll, ...defined(given) }
}

/** The selection of a picture an edit of it starts from, refused when nothing is selected. */
function selectionToChange(path: string): CanvasSelection {
  throwRefusal(selectionRefusal(path), null)
  return selectionOf(useCanvasViews.getState(), path)
}

/** What each refinement reads `by` as, for the descriptions. */
const MODIFY_WORDS =
  'feather (its radius: the edge fades over about that much either side, its pixels partly selected — a stroke, a fill, a gradient, a clone, a blur or a clear fades along it), expand and contract (by that distance, corners rounded), smooth (its radius: specks smaller than it go, pinholes fill, sharp corners round), border (its width: the band straddling the edge, softened along both sides)'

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
    description: `Selects by colour, as the magic wand does: on a layer of a picture (default the active one), read as it shows there (placed under its groups, its mask applied; a locked layer is read too) — or, with sampleAll, on the picture as it is seen, every layer and adjustment — the pixels whose colour is within tolerance of the one at x, y (picture pixels) on each channel, alpha included — with contiguous only those reached from that point through such pixels, side by side, else every one of the layer. Beyond the layer counts as transparent. With antiAlias its edge is softened one pixel wide: a stroke, a fill or a clear fades over it. It meets the selection already there by mode: replace (default), add, subtract, intersect. Default tolerance, contiguous, antiAlias and sampleAll: the tab’s wand (image.setTool; at first 32, true, true and false). Refused on a group or an adjustment layer unless sampleAll. Returns what image.get returns — selection, the box of what is selected, null when nothing is; softSelection, whether some pixels are only partly selected. Not an undo step.`,
    input: withPath({
      layerId: LAYER_ID,
      x: COORDINATE,
      y: COORDINATE,
      ...WAND,
      mode: z.enum(SELECTION_MODES).optional(),
    }),
    risk: 'read',
    unavailable: noProject,
    run: async ({ path, layerId, x, y, mode = 'replace', ...given }) => {
      const { host, at } = await engineOf(path)
      const chosen = at()
      const layer = layerOf(chosen, layerId)
      const { width, height } = stackOf(chosen)
      if (x < 0 || y < 0 || x >= width || y >= height)
        throw new Error(`${x}, ${y} is off the picture, which is ${width} × ${height} pixels`)
      const views = useCanvasViews.getState()
      const region = host.wandRegion(layer.id, { x, y }, wandOf(chosen, given))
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
      'Drops the selection of a picture, and the crop frame when one is drawn (Esc in its tab): the brush reaches the whole layer again. While a filter is being set (image.showFilter), lets go of that filter alone, as image.cancelFilter does, and keeps the selection it was cut to. While the pen draws a subpath, it only ends that subpath, as Esc does in Photoshop: the next press of the pen starts another, and the selection stays. Not an undo step.',
    input: withPath({}),
    risk: 'read',
    unavailable: noProject,
    run: ({ path }) => {
      const chosen = openPathOf(path)
      const views = useCanvasViews.getState()
      // Esc takes off what is on top first: the filter being set over its selection, then the
      // subpath the pen is drawing.
      if (filteringOf(views, chosen)) {
        views.setFiltering(chosen, null)
        return report(chosen)
      }
      if (canvasHost(chosen)?.endPenPath() === true) return report(chosen)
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
  // Image › Modify the selection, Grow, Similar and the quick selection.
  defineAction({
    name: 'image.modifySelection',
    title: 'actions.image.modifySelection',
    description: `Modifies the selection of a picture as Image › Modify the selection does (Photoshop’s Select › Modify), by picture pixels: ${MODIFY_WORDS}. Expand, contract, smooth and border read the selection along its half-selected line and give back a hard one — feather after, as in Photoshop. The picture’s own edge is no edge of the selection: a whole picture stays whole. Default by: the tab’s (image.setTool modifyBy; at first ${DEFAULT_MODIFY}). Refused with nothing selected. Not an undo step.`,
    input: withPath({
      how: z.enum(REFINEMENTS),
      by: z
        .number()
        .min(MIN_REFINE)
        .max(MAX_REFINE)
        .optional()
        .describe(`Picture pixels, ${MIN_REFINE} to ${MAX_REFINE}. Default: the tab’s modifyBy`),
    }),
    risk: 'read',
    unavailable: noProject,
    run: async ({ path, how, by }) => {
      const chosen = (await engineOf(path)).at()
      const { width, height } = stackOf(chosen)
      const selection = selectionToChange(chosen)
      const amount = by ?? toolOf(useCanvasViews.getState(), chosen).modifyBy
      return selected(chosen, refineSelection(selection, how, amount, { width, height }))
    },
  }),
  defineAction({
    name: 'image.growSelection',
    title: 'actions.image.growSelection',
    description:
      'Grows the selection of a picture by colour, as Image › Modify the selection › Grow and Similar do: the pixels of a layer (default the active one; with sampleAll, the picture as it is seen) whose colour falls within tolerance of the range the selected ones span, on each channel, alpha included — with contiguous (default) only those touching the selection through such pixels (Grow: each call reaches a little further), else every one of the picture (Similar). Default tolerance and sampleAll: the tab’s wand. Refused with nothing selected, and on a group or an adjustment layer unless sampleAll. Not an undo step.',
    input: withPath({
      layerId: LAYER_ID,
      tolerance: WAND.tolerance,
      contiguous: z
        .boolean()
        .optional()
        .describe(
          'true (default): only what touches the selection (Grow); false: every such pixel (Similar)',
        ),
      sampleAll: WAND.sampleAll,
    }),
    risk: 'read',
    unavailable: noProject,
    run: async ({ path, layerId, contiguous = true, ...given }) => {
      const { host, at } = await engineOf(path)
      const chosen = at()
      const layer = layerOf(chosen, layerId)
      const selection = selectionToChange(chosen)
      const wand = { ...wandOf(chosen, given), contiguous }
      const grown = host.grownRegion(layer.id, selection, wand)
      if (typeof grown === 'string') throwRefusal(grown, layer)
      return selected(chosen, grown)
    },
  }),
  defineAction({
    name: 'image.quickSelect',
    title: 'actions.image.quickSelect',
    description:
      'Selects with the quick selection brush along one stroke, as the tool does under the hand (Shift W): along points (picture pixels), a brush of size whose dabs take the pixels under them and grow from each to the region of like colour around it, stopping at its edges — on a layer (default the active one) or, with sampleAll, the picture as it is seen. mode add (default) adds what it reaches to the selection, subtract takes it away. Default size and sampleAll: the tab’s (image.setTool). Refused on a group or an adjustment layer unless sampleAll. Returns what image.get returns. Not an undo step.',
    input: withPath({
      layerId: LAYER_ID,
      points: z
        .array(POINT)
        .min(1)
        .max(10_000)
        .describe('The stroke’s path in picture pixels; a dab every quarter of the size along it'),
      size: BRUSH.size,
      mode: z.enum(['add', 'subtract']).optional().describe('Default add'),
      sampleAll: WAND.sampleAll,
    }),
    risk: 'read',
    unavailable: noProject,
    run: async ({ path, layerId, points, size, mode = 'add', sampleAll }) => {
      const { host, at } = await engineOf(path)
      const chosen = at()
      const layer = layerOf(chosen, layerId)
      const views = useCanvasViews.getState()
      const held = toolOf(views, chosen)
      const stroke = {
        size: size ?? held.brush.size,
        mode,
        sampleAll: sampleAll ?? held.sampleAll,
      }
      const base = selectionOf(views, chosen)
      const region = host.quickRegion(layer.id, base, points, stroke)
      if (typeof region === 'string') throwRefusal(region, layer)
      return selected(chosen, region)
    },
  }),
]
