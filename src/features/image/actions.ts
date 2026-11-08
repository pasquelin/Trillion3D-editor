import { z } from 'zod'
import { defineAction, type ActionDef } from '@/core/actions/registry'
import { BRUSH_SIZE, dabsAlong, resizedBrush } from '@/engines/canvas/brush'
import type { StrokeTool } from '@/engines/canvas/CanvasEngine'
import { layerById } from '@/engines/canvas/canvasState'
import { MAX_SIDES, MIN_SIDES } from '@/engines/canvas/shapeGeometry'
import { SELECTION_MODES } from '@/engines/canvas/selectionOps'
import { openDocument } from '@/features/shell/documents'
import { i18n } from '@/i18n/i18n'
import { safeFileName } from '@/model/project'
import { writeFolderFor } from '@/project/roleFolders'
import { canvasEntryOf, canvasSteps, isCanvasDirty, useCanvases } from '@/stores/canvases'
import { canvasViewOf, useCanvasViews } from '@/stores/canvasViews'
import { noProject, projectFs } from '@/stores/project'
import { joinPath } from '@/vfs/types'
import {
  BRUSH,
  brushWith,
  type BrushGiven,
  COLOUR,
  engineOf,
  held,
  needActiveMask,
  openPathOf,
  pathOf,
  report,
  stackOf,
  withPath,
} from './actionSupport'
import { ZOOM_STEPS, zoomCanvas } from './canvasView'
import { DRAW_ACTIONS } from './drawActions'
import {
  freePicture,
  MAX_PICTURE_SIDE,
  plannedSave,
  readPictureStack,
  savePicture,
} from './imageFiles'
import { IMAGE_TOOL_IDS } from './imageTools'
import { GESTURE_WAIT, throwRefusal } from './layerRules'
import { filledPng } from './pictureEncoding'
import { PICTURE_KINDS } from './pictureKinds'
import { LAYER_ACTIONS } from './layerActions'
import { MASK_ACTIONS } from './maskActions'
import { EXPORT_ACTIONS } from './exportActions'
import { TRANSFORM_ACTIONS } from './transformActions'
import { ADJUSTMENT_ACTIONS } from './adjustmentActions'
import { SELECTION_ACTIONS } from './selectionActions'

/**
 * AI Desktop Studio's image editor as agents drive it, without its AI: a picture of the project
 * opened in its tab, painted, undone, zoomed and saved. Each button of the tab calls one of these,
 * and the keys do too. Strokes need the tab's engine, which holds the pixels: an action that paints
 * opens the tab when it is not, and waits for its pixels.
 */

/** The most points one stroke may run through, and the most dabs it may lay along them. */
const MAX_STROKE_POINTS = 10_000
const MAX_STROKE_DABS = 50_000

/**
 * A point of a stroke, bounded as no picture can need more: the largest picture, and a brush's
 * width past either edge — a disc centred off the edge still paints it. Each picture then holds
 * its points to its own size (`checkedStroke`).
 */
const STROKE_COORDINATE = z
  .number()
  .min(-BRUSH_SIZE.max)
  .max(MAX_PICTURE_SIDE + BRUSH_SIZE.max)

const POINTS = z
  .array(z.object({ x: STROKE_COORDINATE, y: STROKE_COORDINATE }))
  .min(1)
  .max(MAX_STROKE_POINTS)
  .describe(
    `The stroke’s path in picture pixels, (0, 0) the top-left corner: dabs are laid along each segment, as a drag lays them. Each point within the picture, or past its edge by no more than the brush’s size; at most ${MAX_STROKE_POINTS} points and ${MAX_STROKE_DABS} dabs (a dab every quarter of the size) per call — split a longer stroke`,
  )

/**
 * Refuses a stroke the picture cannot take: a point further past its edge than the brush reaches,
 * or more dabs than one call lays — each is work on the page's own thread, and a point a billion
 * pixels away would freeze it. Said with what is accepted, so the agent can split it.
 */
function checkedStroke(path: string, points: readonly { x: number; y: number }[], size: number) {
  const state = canvasEntryOf(path)?.state
  if (!state) return
  const { width, height } = state
  const stray = points.find(
    ({ x, y }) => x < -size || y < -size || x > width + size || y > height + size,
  )
  if (stray)
    throw new Error(
      `The point (${stray.x}, ${stray.y}) is outside ${path}: it is ${width} × ${height}, and a stroke may reach ${size} pixels (the brush size) past its edges — x from ${-size} to ${width + size}, y from ${-size} to ${height + size}`,
    )
  const dabs = dabsAlong(points, size)
  if (dabs > MAX_STROKE_DABS)
    throw new Error(
      `This stroke would lay ${dabs} dabs (one every quarter of the brush size, ${size} px): one call lays at most ${MAX_STROKE_DABS}. Split it into several calls, or paint with a larger size`,
    )
}

async function stroked(
  path: string | undefined,
  points: readonly { x: number; y: number }[],
  tool: StrokeTool,
  given: BrushGiven,
) {
  const { host, at } = await engineOf(path)
  const brush = brushWith(at(), given)
  checkedStroke(at(), points, brush.size)
  // A drag by hand in its tab is let finish: the stroke lands after it, a step of its own.
  await host.handsFree(GESTURE_WAIT)
  const refused = host.strokeAlong(points, tool, brush)
  const chosen = at()
  const state = stackOf(chosen)
  throwRefusal(refused, layerById(state, state.activeLayerId))
  return report(chosen)
}

const PICTURE_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'image.open',
    title: 'actions.image.open',
    description: `Opens a picture of the project (${PICTURE_KINDS}) in its tab in the image editor, brought to the front: its layers when a matching <name>.ora sits beside a PNG, else one layer holding the picture. Returns what image.get returns.`,
    input: z.object({
      path: z.string().describe('A picture of the project (`Textures/Wall.png`)'),
    }),
    risk: 'read',
    unavailable: noProject,
    run: async ({ path }) => {
      const chosen = pathOf(path)
      await held(chosen)
      openDocument('image', chosen)
      return report(chosen)
    },
  }),
  defineAction({
    name: 'image.create',
    title: 'actions.image.create',
    description: `Creates a new PNG picture in the project — width × height pixels (up to ${MAX_PICTURE_SIDE} a side), filled with a background colour or left transparent — under a name no file holds, nor a <name>.ora beside it, and opens it in the image editor. Returns its path and what image.get returns.`,
    input: z.object({
      name: z.string().min(1).optional().describe('The file’s name, without extension'),
      folder: z.string().optional().describe('Where to create it. Default: the pictures folder'),
      width: z.number().int().min(1).max(MAX_PICTURE_SIDE).optional().describe('Default 1024'),
      height: z.number().int().min(1).max(MAX_PICTURE_SIDE).optional().describe('Default 1024'),
      background: z
        .union([COLOUR, z.literal('transparent')])
        .optional()
        .describe('#rrggbb or transparent. Default #ffffff'),
    }),
    risk: 'files',
    unavailable: noProject,
    run: async ({ name, folder, width = 1024, height = 1024, background = '#ffffff' }) => {
      const where = await writeFolderFor('image', folder)
      const stem = safeFileName(name ?? i18n.t('image.newName'))
      const path = await freePicture(joinPath(where, `${stem}.png`))
      const fill = background === 'transparent' ? null : background
      await projectFs().write(path, await filledPng(width, height, fill))
      await held(path)
      openDocument('image', path)
      return report(path)
    },
  }),
  defineAction({
    name: 'image.get',
    title: 'actions.image.get',
    description:
      'Describes a picture as the image editor holds it: its size in pixels, its layers bottom first (id, name, kind, visible, opacity, blend, locks, place; a group’s children, a text’s words and type, a shape’s paint, an adjustment’s values) and the active one, its guides, the box of its selection, the crop frame drawn (cropFrame: x, y, width, height, or null), whether it is open and unsaved, its undo and redo steps, where image.save writes it (over a PNG, beside any other picture) and whether a <name>.ora goes beside it, the armed tool and selection mode, the brush, the zoom and what the view shows (rulers, guides, snapping, pixel grid).',
    input: withPath({}),
    risk: 'read',
    unavailable: noProject,
    // Where a save writes asked here alone: a look at the disk, never run on every slider tick.
    run: async ({ path }) => {
      const chosen = pathOf(path)
      // Read once, for both: a picture not open is its file and the stack of the `.ora` beside it.
      const state = canvasEntryOf(chosen)?.state ?? (await readPictureStack(chosen))
      const saved = await plannedSave(chosen, state)
      return { ...(await report(chosen, state)), savesTo: saved.path, layersFile: saved.layers }
    },
  }),
  defineAction({
    name: 'image.setTool',
    title: 'actions.image.setTool',
    description:
      'Arms a tool of the picture’s tab and sets its options — what its tool column and options bar set: move (drag the active layer; arrows nudge it), hand (pan the view), crop (draw a frame, then image.crop applies it), selectRectangle / selectEllipse / selectLasso (draw a selection; selectionMode says how it meets the one there: replace, add, subtract, intersect), shapeRectangle / shapeLine / shapeArrow / shapeEllipse / shapePolygon / shapeStar (draw a shape layer, sides for a polygon or a star), brush (soft edge), pencil (hard edge), text (click to type a caption), eraser, fill (the bucket: fills the layer or the selection), picker (the eyedropper: takes the colour under the pointer). The brush: size, hardness (brush only), opacity, color; resize steps the size one notch larger or smaller, as [ and ] do. mask true: the brush, pencil, eraser and bucket paint the active layer’s mask in greys (the colour’s grey; the eraser paints white, which shows) — false, its pixels again. Session state: not an undo step, not saved. Returns what image.get returns.',
    input: withPath({
      tool: z.enum(IMAGE_TOOL_IDS).optional(),
      ...BRUSH,
      hardness: z.number().min(0).max(1).optional().describe('0 feathered to 1 hard'),
      color: COLOUR.optional(),
      resize: z.enum(['larger', 'smaller']).optional(),
      selectionMode: z.enum(SELECTION_MODES).optional(),
      sides: z
        .number()
        .int()
        .min(MIN_SIDES)
        .max(MAX_SIDES)
        .optional()
        .describe('Polygon corners or star points'),
      mask: z.boolean().optional().describe('true: paint the active layer’s mask'),
    }),
    risk: 'read',
    unavailable: noProject,
    run: ({ path, tool, resize, selectionMode, sides, mask, ...given }) => {
      const chosen = openPathOf(path)
      const views = useCanvasViews.getState()
      if (mask === true) needActiveMask(chosen)
      if (tool) views.setTool(chosen, tool)
      views.setToolOptions(chosen, { selectionMode, sides, paintsMask: mask })
      const brush = brushWith(chosen, given)
      views.setBrush(chosen, resize ? resizedBrush(brush, resize) : brush)
      return report(chosen)
    },
  }),
  defineAction({
    name: 'image.paintStroke',
    title: 'actions.image.paintStroke',
    description:
      'Paints one stroke on the active layer of a picture, along points in picture pixels — with the brush (soft edge, by hardness) or the pencil (hard edge), in a colour, size and opacity; what is left out is the tab’s brush. One undo step; nothing is written until image.save.',
    input: withPath({
      points: POINTS,
      tool: z.enum(['brush', 'pencil']).optional().describe('Default brush'),
      ...BRUSH,
      hardness: z.number().min(0).max(1).optional().describe('0 feathered to 1 hard; brush only'),
      color: COLOUR.optional(),
    }),
    risk: 'edit',
    unavailable: noProject,
    run: ({ path, points, tool = 'brush', ...given }) => stroked(path, points, tool, given),
  }),
  defineAction({
    name: 'image.erase',
    title: 'actions.image.erase',
    description:
      'Erases along points of a picture (picture pixels) back to transparency on its active layer, with a size and an opacity — what the eraser does under the hand. One undo step; nothing is written until image.save.',
    input: withPath({ points: POINTS, ...BRUSH }),
    risk: 'edit',
    unavailable: noProject,
    run: ({ path, points, ...given }) => stroked(path, points, 'eraser', given),
  }),
  defineAction({
    name: 'image.undo',
    title: 'actions.image.undo',
    description:
      'Undoes the last edit of a picture — a stroke, a layer added, set, merged, a crop, a guide… (⌘Z in its tab), pixels included.',
    input: withPath({}),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path }) => {
      const chosen = openPathOf(path)
      return { undone: canvasSteps.undo(chosen), ...(await report(chosen)) }
    },
  }),
  defineAction({
    name: 'image.redo',
    title: 'actions.image.redo',
    description: 'Redoes the last undone edit of a picture (⇧⌘Z in its tab).',
    input: withPath({}),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path }) => {
      const chosen = openPathOf(path)
      return { redone: canvasSteps.redo(chosen), ...(await report(chosen)) }
    },
  }),
  defineAction({
    name: 'image.zoom',
    title: 'actions.image.zoom',
    description:
      'Moves the view of a picture’s tab: in and out by one stop around the middle of what is seen, fit (the whole picture in the panel, never magnified) or actual (one picture pixel per screen pixel) — ⌘= ⌘- ⌘0 ⌘1. Session state: not an undo step.',
    input: withPath({ zoom: z.enum(ZOOM_STEPS) }),
    risk: 'read',
    unavailable: noProject,
    run: ({ path, zoom }) => {
      const chosen = openPathOf(path)
      zoomCanvas(chosen, zoom)
      return { path: chosen, zoom: canvasViewOf(useCanvasViews.getState(), chosen).viewport.scale }
    },
  }),
  defineAction({
    name: 'image.save',
    title: 'actions.image.save',
    description: `Writes a picture as its tab shows it (⌘S): a PNG over itself; any other picture (${PICTURE_KINDS}) as a new PNG beside it, which its tab then follows — the source is left as it was. When the picture holds more than one plain layer (or guides, a moved or hidden layer…), its layers also go into an OpenRaster <name>.ora beside the PNG, which reopens with it; a <name>.ora there that holds another picture's layers is never written over: the PNG then goes beside too, under a name free for both. What wears the PNG (a material, a sky) follows. Returns where the picture now is (path: the new PNG once its tab followed; the source when a tab already held that PNG, which leaves the source unsaved), the PNG written (png) and the .ora (layers) — or written false when there was nothing unsaved.`,
    input: withPath({}),
    risk: 'files',
    unavailable: noProject,
    run: async ({ path }) => {
      const chosen = openPathOf(path)
      if (!isCanvasDirty(useCanvases.getState(), chosen)) return { path: chosen, written: false }
      return { ...(await savePicture(chosen)), written: true }
    },
  }),
]

export const IMAGE_ACTIONS: ActionDef[] = [
  ...PICTURE_ACTIONS,
  ...LAYER_ACTIONS,
  ...MASK_ACTIONS,
  ...EXPORT_ACTIONS,
  ...ADJUSTMENT_ACTIONS,
  ...SELECTION_ACTIONS,
  ...DRAW_ACTIONS,
  ...TRANSFORM_ACTIONS,
]
