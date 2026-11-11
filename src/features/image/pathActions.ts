import { z } from 'zod'
import { defined } from '@shared/guards'
import { defineAction, type ActionDef } from '@/core/actions/registry'
import type { Command } from '@/core/history'
import type { BrushSettings } from '@/engines/canvas/brush'
import {
  addLayer,
  outlineOnPage,
  removeEntry,
  setEntry,
  setShapeOutline,
} from '@/engines/canvas/commands'
import {
  DEFAULT_SHAPE_SIDES,
  layerById,
  shapeLayer,
  TEXT_SIDES,
  type CanvasState,
  type PathAnchor,
  type ShapeLayer,
  type Subpath,
  type TextLayer,
} from '@/engines/canvas/canvasState'
import { outlineLocked, penTargetOf, targetKey, type PenAim } from '@/engines/canvas/penEdits'
import { pathSelection, SELECTION_MODES, combineSelections } from '@/engines/canvas/selectionOps'
import { MAX_REFINE, refineSelection } from '@/engines/canvas/selectionRefine'
import { antiAliasedSelection } from '@/engines/canvas/wand'
import { pathBox, shapePaint } from '@/engines/canvas/shapeGeometry'
import {
  contoursOf,
  movedAnchors,
  namesAnchors,
  regionsOf,
  withoutAnchors,
  type AnchorRef,
} from '@/engines/canvas/vectorPath'
import { newId } from '@/helpers/ids'
import { activeOf, selectionOf, toolOf, useCanvasViews } from '@/stores/canvasViews'
import { noProject } from '@/stores/project'
import {
  BRUSH,
  brushWith,
  COLOUR,
  COORDINATE,
  editing,
  engineOf,
  HARDNESS,
  LAYER_ID,
  layerOf,
  openPathOf,
  PATH_ID,
  POINT,
  poured,
  report,
  stackOf,
  stroked,
  entryOf,
  withPath,
} from './actionSupport'
import { captionAlong, numberedName } from './components/layerWords'
import { needLight, TEXT_STYLE, textChanges } from './drawActions'
import { canvasHost, type CanvasHost } from './canvasHosts'
import { cleared, pathRefusal, throwRefusal } from './layerRules'
import { selected } from './selectionActions'
import { maskShifter } from './vectorPorts'

/**
 * The picture's vector paths as agents drive them — Photoshop's Paths panel and its pen: a path
 * made, set or deleted by call, anchors and handles in picture pixels; then what a path is for —
 * a selection, a fill, a stroke of the brush, a shape layer, words along it. Each edit of a path or
 * of the stack is ONE undo step; choosing the active path and making a selection are not.
 */

/** The most anchors one subpath, and the most subpaths one path, takes by call. */
const MAX_ANCHORS = 4_000
const MAX_SUBPATHS = 200

const ANCHOR = z.object({
  x: COORDINATE,
  y: COORDINATE,
  in: POINT.nullable()
    .optional()
    .describe(
      'The handle bending the segment that arrives at this anchor, in picture pixels; left out or null, that end of it is straight',
    ),
  out: POINT.nullable().optional().describe('The handle bending the segment that leaves it'),
  smooth: z
    .boolean()
    .optional()
    .describe(
      'Whether its two handles stay in one line, as a smooth point: pulling one with the pen turns the other. Default: true when it has both',
    ),
})

const SUBPATHS = z
  .array(
    z.object({
      anchors: z.array(ANCHOR).min(1).max(MAX_ANCHORS),
      closed: z.boolean().optional().describe('true: its last anchor joins its first'),
    }),
  )
  .max(MAX_SUBPATHS)
  .describe(
    `The path's subpaths, each a run of anchors joined by cubic Bézier segments — from an anchor by its out handle and the next one's in handle to it; an anchor with no handles is a corner, and a segment between two of them a straight line. At most ${MAX_SUBPATHS} subpaths of ${MAX_ANCHORS} anchors`,
  )

type GivenSubpaths = z.infer<typeof SUBPATHS>

/** Subpaths as a call gives them, in the path's own terms. */
function subpathsOf(given: GivenSubpaths): Subpath[] {
  return given.map(({ anchors, closed }) => ({
    closed: closed === true && anchors.length > 1,
    anchors: anchors.map((anchor): PathAnchor => ({
      x: anchor.x,
      y: anchor.y,
      in: anchor.in ?? null,
      out: anchor.out ?? null,
      smooth: anchor.smooth ?? (anchor.in != null && anchor.out != null),
    })),
  }))
}

/** Which anchors a call names, each by its subpath and its place in it, as image.get lists them. */
const ANCHOR_REFS = z
  .array(
    z.object({
      subpath: z.number().int().min(0).max(MAX_SUBPATHS),
      index: z.number().int().min(0).max(MAX_ANCHORS),
    }),
  )
  .min(1)
  .max(MAX_ANCHORS)
  .optional()
  .describe(
    'The anchors, each its subpath and its place in it from 0. Default: the ones the pen has selected in the picture’s tab — the anchor it just laid, those ⌘-clicked (⇧⌘ adds one)',
  )

const OUTLINE_OF = LAYER_ID.describe(
  'A shape layer, whose outline is edited instead of a vector path — a live shape (rectangle, ellipse…) becoming a path shape',
)

/**
 * What a call edits the anchors of — a vector path, or a shape layer's outline on the page — and
 * how what it leaves is written there: the path as it was read, its subpaths replaced, or the
 * shape's outline (`setShapeOutline`), its linked mask moved with it.
 */
type Aimed = PenAim & { name: string; written: (subpaths: Subpath[]) => Command<CanvasState> }

/** The layer `layerId` when a call may edit its outline: a shape, its outline unlocked. */
function outlineLayer(path: string, layerId: string): ShapeLayer {
  const layer = layerOf(path, layerId)
  if (layer.kind !== 'shape')
    throw new Error(`${layer.name} is not a shape layer: it has no outline`)
  if (outlineLocked(layer))
    throw new Error(
      `${layer.name} is locked: unlock its pixels and its place first (image.setLayer)`,
    )
  return layer
}

/**
 * What the anchors a call names are anchors of: the shape layer `layerId`, the path `pathId`; with
 * neither, what the pen edits (`penTargetOf`) — the active path, else the active shape layer, a
 * locked one refused with its reason (`outlineLayer`). `at` reads the picture's path at each call,
 * as a port does.
 */
function aimedAt(at: () => string, pathId: string | undefined, layerId: string | undefined): Aimed {
  const path = at()
  const state = stackOf(path)
  const shapeOf = (layer: ShapeLayer): Aimed => ({
    target: { kind: 'shape', layerId: layer.id },
    name: layer.name,
    subpaths: outlineOnPage(state, layer),
    written: subpaths => setShapeOutline(layer.id, subpaths, maskShifter(at)),
  })
  if (layerId !== undefined) return shapeOf(outlineLayer(path, layerId))
  const pen =
    pathId === undefined
      ? penTargetOf(state, activeOf(useCanvasViews.getState(), path, 'paths', state))
      : null
  if (pen?.target.kind === 'shape') return shapeOf(outlineLayer(path, pen.target.layerId))
  // No path active, and the active shape is one the pen turns down: its lock, said.
  const active = layerById(state, state.activeLayerId)
  if (pathId === undefined && !pen && active?.kind === 'shape') outlineLayer(path, active.id)
  const held = entryOf('paths', path, pathId)
  return {
    target: { kind: 'path', id: held.id },
    name: held.name,
    subpaths: held.subpaths,
    written: subpaths => setEntry('paths', { ...held, subpaths }),
  }
}

/** The anchors a call names, or those the pen has selected on what it aims at; each one there. */
function anchorsOf(path: string, aimed: Aimed, given: AnchorRef[] | undefined): AnchorRef[] {
  const picked = canvasHost(path)?.penSelection()
  const held = picked && targetKey(picked.target) === targetKey(aimed.target)
  const anchors = given ?? (held ? picked.anchors : [])
  if (anchors.length === 0)
    throw new Error(
      `No anchor of ${aimed.name} is selected: select some with the pen (⌘-click, ⇧⌘-click to add), or name them (anchors)`,
    )
  if (!namesAnchors(aimed.subpaths, anchors)) {
    const counts = aimed.subpaths.map(({ anchors: run }, at) => `${at}: ${run.length}`).join(', ')
    throw new Error(`${aimed.name} has no such anchor: its subpaths hold ${counts || 'none'}`)
  }
  return anchors
}

/** What a call editing anchors names: the picture, the path or the shape layer, the anchors. */
type AnchorCall = {
  path?: string
  pathId?: string
  layerId?: string
  anchors?: AnchorRef[]
}

/**
 * The anchors a call names — or the pen's — of what it aims at (`aimedAt`), changed by `change`
 * and written back as one undo step.
 */
async function editAnchors(
  { path, pathId, layerId, anchors }: AnchorCall,
  change: (subpaths: Subpath[], picked: AnchorRef[]) => Subpath[],
) {
  const edit = await editing(path)
  const aimed = aimedAt(edit.at, pathId, layerId)
  const changed = change(aimed.subpaths, anchorsOf(edit.at(), aimed, anchors))
  edit.step(() => aimed.written(changed), `${aimed.name} did not change`)
  return report(edit.at())
}

/** A path's subpaths as runs a stroke follows, a closed one back to its start. */
const runsOf = (subpaths: readonly Subpath[]) =>
  contoursOf(subpaths).map(({ points, closed }) => {
    const [first] = points
    return closed && first ? [...points, first] : points
  })

export const PATH_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'image.addPath',
    title: 'actions.image.addPath',
    description:
      'Adds a vector path to a picture — a row of Photoshop’s Paths panel, what its pen draws — named (default « Path n »), with the subpaths given or none yet, and makes it the active path, which the pen goes on drawing on and the path operations act on. Saved with the picture’s layers (.ora). One undo step. Returns its id.',
    input: withPath({
      name: z.string().min(1).optional(),
      subpaths: SUBPATHS.optional(),
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, name, subpaths = [] }) => {
      const edit = await editing(path)
      const id = newId()
      const named = name ?? numberedName('imageTools.pathName', edit.stack().paths)
      edit.step(
        () => setEntry('paths', { id, name: named, subpaths: subpathsOf(subpaths) }),
        'The path could not be added',
      )
      useCanvasViews.getState().setActive(edit.at(), 'paths', id)
      return { pathId: id, ...(await report(edit.at())) }
    },
  }),
  defineAction({
    name: 'image.setPath',
    title: 'actions.image.setPath',
    description:
      'Sets a vector path of a picture (default the active one): its name, and its subpaths given whole in place of the ones it has — anchors and handles in picture pixels, as image.get reads them. What is left out is kept. One undo step.',
    input: withPath({
      pathId: PATH_ID,
      name: z.string().min(1).optional(),
      subpaths: SUBPATHS.optional(),
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, pathId, name, subpaths }) => {
      const edit = await editing(path)
      const held = entryOf('paths', edit.at(), pathId)
      const next = {
        ...held,
        ...defined({ name, subpaths: subpaths && subpathsOf(subpaths) }),
      }
      // Pushed only when it changes: `setEntry('paths', …)` refuses the path it already is.
      if (JSON.stringify(next) !== JSON.stringify(held))
        edit.step(() => setEntry('paths', next), `${held.name} did not change`)
      return report(edit.at())
    },
  }),
  defineAction({
    name: 'image.removePath',
    title: 'actions.image.removePath',
    description:
      'Deletes a vector path of a picture (default the active one). What was made from it — a selection, a fill, a shape, words along it — stays. One undo step.',
    input: withPath({ pathId: PATH_ID }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, pathId }) => {
      const edit = await editing(path)
      const held = entryOf('paths', edit.at(), pathId)
      edit.step(() => removeEntry('paths', held.id), `${held.name} could not be deleted`)
      return report(edit.at())
    },
  }),
  defineAction({
    name: 'image.selectPath',
    title: 'actions.image.selectPath',
    description:
      'Makes a vector path of a picture the active one — what the pen draws on, the overlay shows and the path operations act on by default — or, pathId null, none: the pen’s next press then starts a new path. Session state: not an undo step.',
    input: withPath({
      pathId: z.string().nullable().describe('A path’s id (image.get lists paths), or null'),
    }),
    risk: 'read',
    unavailable: noProject,
    run: ({ path, pathId }) => {
      const chosen = openPathOf(path)
      if (pathId !== null) entryOf('paths', chosen, pathId)
      useCanvasViews.getState().setActive(chosen, 'paths', pathId)
      return report(chosen)
    },
  }),
  defineAction({
    name: 'image.pathToSelection',
    title: 'actions.image.pathToSelection',
    description: `Makes a selection of a vector path’s inside (default the active path), as Photoshop’s Make Selection: every subpath closed — an open one by a straight line back to its start — one inside another a hole, one inside that hole selected again; two that only overlap both selected. mode says how it meets the selection already there: replace (default), add, subtract, intersect (${SELECTION_MODES.join(', ')}). Hard-edged by default, as the lasso's and as image.fillPath fills the same inside — antiAlias true softens its edge a pixel wide, as the magic wand's; feather (picture pixels) fades it as Image › Modify the selection › Feather does, before it meets the selection there. Not an undo step.`,
    input: withPath({
      pathId: PATH_ID,
      mode: z.enum(SELECTION_MODES).optional(),
      antiAlias: z
        .boolean()
        .optional()
        .describe('true softens the edge a pixel wide, as the magic wand’s. Default false'),
      feather: z
        .number()
        .min(0)
        .max(MAX_REFINE)
        .optional()
        .describe(`Picture pixels, 0 to ${MAX_REFINE}: a feathered edge. Default 0`),
    }),
    risk: 'read',
    unavailable: noProject,
    run: async ({ path, pathId, mode = 'replace', antiAlias = false, feather = 0 }) => {
      const chosen = (await engineOf(path)).at()
      const held = entryOf('paths', chosen, pathId)
      throwRefusal(pathRefusal(held, 'inside'), null)
      const { width, height } = stackOf(chosen)
      const size = { width, height }
      const inside = pathSelection(contoursOf(held.subpaths), size)
      const softened = antiAlias ? antiAliasedSelection(inside, size) : inside
      const made = feather > 0 ? refineSelection(softened, 'feather', feather, size) : softened
      const was = selectionOf(useCanvasViews.getState(), chosen)
      return selected(chosen, combineSelections(was, made, mode, size))
    },
  }),
  defineAction({
    name: 'image.fillPath',
    title: 'actions.image.fillPath',
    description:
      'Fills the inside of a vector path (default the active path) on a layer (default the active one), as Photoshop’s Fill Path: its inside as image.pathToSelection takes it, cut to the selection when there is one, with a colour — default the brush’s — or back to transparency with transparent. On the layer’s pixels, or, layerId left out, on its mask while the tab paints the mask. Refused where image.fill is. One undo step.',
    input: withPath({
      pathId: PATH_ID,
      layerId: LAYER_ID,
      color: z.union([COLOUR, z.literal('transparent')]).optional(),
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, pathId, layerId, color }) => {
      const { at } = await engineOf(path)
      const held = entryOf('paths', at(), pathId)
      throwRefusal(pathRefusal(held, 'inside'), null)
      const contours = contoursOf(held.subpaths)
      // Refused where the bucket is: the path it fills was checked above, the one named.
      return poured('fill', at(), layerId, (host, chosen, aim) => {
        const ink = color === 'transparent' ? null : brushWith(chosen, { color }).color
        return host.fillPath(aim.layerId, contours, ink, aim.surface)
      })
    },
  }),
  defineAction({
    name: 'image.strokePath',
    title: 'actions.image.strokePath',
    description:
      'Strokes a vector path (default the active path) on a layer (default the active one) with a brush, as Photoshop’s Stroke Path: each subpath a drag of the tool — brush (soft edge, by hardness, default), pencil (hard) or eraser — along its curves, a closed one back to its start, with the brush’s size, hardness, opacity and colour, what is left out the tab’s. Cut to the selection when there is one. Refused where image.paintStroke is (pixels locked, a text, shape, group or adjustment layer…). One undo step.',
    input: withPath({
      pathId: PATH_ID,
      layerId: LAYER_ID,
      tool: z.enum(['brush', 'pencil', 'eraser']).optional().describe('Default brush'),
      ...BRUSH,
      hardness: HARDNESS,
      color: COLOUR.optional(),
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, pathId, layerId, tool = 'brush', ...given }) => {
      const chosen = (await engineOf(path)).at()
      const held = entryOf('paths', chosen, pathId)
      throwRefusal(pathRefusal(held, 'segment'), null)
      const runs = runsOf(held.subpaths)
      const lay = (host: CanvasHost, brush: BrushSettings, layer: string | null) =>
        host.strokeRuns(runs, tool, brush, layer)
      return stroked(chosen, runs, given, lay, { layerId, stored: true })
    },
  }),
  defineAction({
    name: 'image.removeAnchors',
    title: 'actions.image.removeAnchors',
    description:
      'Deletes anchors of a vector path (default the active one) — or, layerId given, of a shape layer’s outline; with neither and no path active, of the active shape layer — as Delete does in the picture’s tab while the pen has anchors selected: their neighbours joined, a subpath left with fewer than two anchors deleted with them. Default anchors: the ones the pen has selected there. A live shape (rectangle, ellipse…) becomes a path shape. One undo step.',
    input: withPath({ pathId: PATH_ID, layerId: OUTLINE_OF, anchors: ANCHOR_REFS }),
    risk: 'edit',
    unavailable: noProject,
    run: call => editAnchors(call, withoutAnchors),
  }),
  defineAction({
    name: 'image.moveAnchors',
    title: 'actions.image.moveAnchors',
    description:
      'Moves anchors of a vector path (default the active one) — or, layerId given, of a shape layer’s outline; with neither and no path active, of the active shape layer — by x, y picture pixels, each with its handles, as the pen’s ⌘-drag (the direct selection) does. Default anchors: the ones the pen has selected in the picture’s tab. A live shape (rectangle, ellipse…) becomes a path shape. One undo step.',
    input: withPath({
      pathId: PATH_ID,
      layerId: OUTLINE_OF,
      anchors: ANCHOR_REFS,
      by: POINT.describe('How far, in picture pixels'),
    }),
    risk: 'edit',
    unavailable: noProject,
    run: ({ by, ...call }) =>
      editAnchors(call, (subpaths, picked) => movedAnchors(subpaths, picked, by.x, by.y)),
  }),
  defineAction({
    name: 'image.endSubpath',
    title: 'actions.image.endSubpath',
    description:
      'Ends the subpath the pen is drawing in a picture’s tab, as Esc does there (Photoshop’s): its next click starts another subpath of the same path, which stays as it is. Refused when the pen draws none. Not an undo step.',
    input: withPath({}),
    risk: 'read',
    unavailable: noProject,
    run: ({ path }) => {
      const chosen = openPathOf(path)
      cleared('endSubpath', chosen, stackOf(chosen))
      canvasHost(chosen)?.endPenPath()
      return report(chosen)
    },
  }),
  defineAction({
    name: 'image.pathToShape',
    title: 'actions.image.pathToShape',
    description:
      'Makes a vector path (default the active path) a shape layer above the active layer, named after it unless named: its inside filled with the brush’s colour, as image.fillPath fills it — or, a path that encloses nothing, its line stroked with the brush’s colour at a quarter of its size. Its paint stays editable as any shape’s (image.setShape); the path stays as it is. One undo step. Returns the layer’s id.',
    input: withPath({ pathId: PATH_ID, name: z.string().min(1).optional() }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, pathId, name }) => {
      const edit = await editing(path)
      const held = entryOf('paths', edit.at(), pathId)
      throwRefusal(pathRefusal(held, 'segment'), null)
      const { brush } = toolOf(useCanvasViews.getState(), edit.at())
      const fills = regionsOf(contoursOf(held.subpaths)).length > 0
      const paint = fills
        ? { fill: brush.color, stroke: null }
        : shapePaint('line', brush.color, brush.size)
      // Drawn from its box's corner, as every shape is, with room for its stroke.
      const laid = pathBox(held.subpaths, paint.stroke?.width ?? 0)
      if (!laid) throw new Error(`${held.name} has no anchor to make a shape of`)
      const id = newId()
      const layer = shapeLayer(id, name ?? held.name, laid.corner, {
        shape: 'path',
        from: { x: 0, y: 0 },
        to: laid.to,
        sides: DEFAULT_SHAPE_SIDES,
        ...paint,
        subpaths: laid.subpaths,
      })
      edit.step(() => addLayer(layer), 'The shape could not be added')
      return { layerId: id, ...(await report(edit.at())) }
    },
  }),
  defineAction({
    name: 'image.addTextOnPath',
    title: 'actions.image.addTextOnPath',
    description:
      'Adds a text layer to a picture whose words run along a vector path (default the active path), above the active layer — Photoshop’s type on a path: along subpath subpath (default the first), its first letter offset pixels along it (default 0), standing on its side — above reads the way the path runs, below the other side read the other way (Photoshop’s flip). On one line; what the path leaves no room for is not drawn. The caption keeps a copy of the subpath: the path can change or go, the words stay. Edited as any caption (image.setText, its offset and side included). Default colour: the brush’s. One undo step. Returns its id.',
    input: withPath({
      pathId: PATH_ID,
      subpath: z.number().int().min(0).optional().describe('Which subpath, from 0. Default 0'),
      text: z.string().min(1),
      offset: z.number().min(0).max(1_000_000).optional().describe('Pixels along the path'),
      side: z.enum(TEXT_SIDES).optional().describe('Default above'),
      name: z.string().min(1).optional().describe('Default « Text »'),
      ...TEXT_STYLE.shape,
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({
      path,
      pathId,
      subpath = 0,
      text,
      offset = 0,
      side = 'above',
      name,
      ...style
    }) => {
      const edit = await editing(path)
      needLight(edit.at(), style.intensity)
      const held = entryOf('paths', edit.at(), pathId)
      const run = held.subpaths[subpath]
      if (!run || run.anchors.length < 2)
        throw new Error(
          `${held.name} has no subpath ${subpath} with a segment to run along: it has ${held.subpaths.length} subpath(s)`,
        )
      const id = newId()
      const color = brushWith(edit.at(), { color: style.color }).color
      const layer: TextLayer = {
        ...captionAlong(id, text, run, { offset, side }, color),
        ...textChanges({ ...style, color: undefined }),
        ...defined({ name }),
      }
      edit.step(() => addLayer(layer), 'The text could not be added')
      return { layerId: id, ...(await report(edit.at())) }
    },
  }),
]
