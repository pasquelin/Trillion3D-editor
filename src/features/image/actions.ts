import { z } from 'zod'
import { defined } from '@shared/guards'
import { ZOOM_STEPS } from '@/components/zoomSteps'
import { defineAction, type ActionDef } from '@/core/actions/registry'
import { BRUSH_SIZE, resizedBrush } from '@/engines/canvas/brush'
import type { StrokeTool } from '@/engines/canvas/CanvasEngine'
import type { RetouchEffect } from '@/engines/canvas/retouch'
import { MAX_SIDES, MIN_SIDES } from '@/engines/canvas/shapeGeometry'
import { SELECTION_MODES } from '@/engines/canvas/selectionOps'
import { GRADIENT_KINDS } from '@/engines/canvas/gradient'
import { MAX_REFINE, MIN_REFINE } from '@/engines/canvas/selectionRefine'
import { templateStem, UNNAMED } from '@/features/library/templateWords'
import { folderField } from '@/features/document/fileDocumentFamily'
import { openDocument } from '@/features/shell/documents'
import { safeFileName } from '@/model/project'
import { writeFolderFor } from '@/project/roleFolders'
import { canvasEntryOf, canvasSteps, isCanvasDirty, useCanvases } from '@/stores/canvases'
import { canvasViewOf, toolOf, useCanvasViews } from '@/stores/canvasViews'
import { noProject, projectFs } from '@/stores/project'
import { joinPath } from '@/vfs/types'
import {
  BRUSH,
  HARDNESS,
  brushWith,
  type BrushGiven,
  COLOUR,
  held,
  LAYER_ID,
  MAX_STROKE_DABS,
  MAX_STROKE_POINTS,
  needActiveMask,
  openPathOf,
  pathOf,
  POINT,
  report,
  handsOff,
  stoppedBy,
  stroked,
  WAND,
  withPath,
} from './actionSupport'
import { zoomCanvas } from './canvasView'
import { DRAW_ACTIONS } from './drawActions'
import { FILTER_ACTIONS } from './filterActions'
import {
  freePicture,
  MAX_PICTURE_SIDE,
  plannedSave,
  readPictureStack,
  savePicture,
} from './imageFiles'
import { ImageTemplate, imageStart } from './imageTemplates'
import { IMAGE_TOOL_IDS } from './imageTools'
import { filledPng } from '@/helpers/pictureEncoding'
import { PICTURE_KINDS } from './pictureKinds'
import { LAYER_ACTIONS } from './layerActions'
import { MASK_ACTIONS } from './maskActions'
import { EXPORT_ACTIONS } from './exportActions'
import { TRANSFORM_ACTIONS } from './transformActions'
import { ADJUSTMENT_ACTIONS } from './adjustmentActions'
import { STYLE_ACTIONS } from './styleActions'
import { SELECTION_ACTIONS } from './selectionActions'
import { PATH_ACTIONS } from './pathActions'
import { SLICE_ACTIONS } from './sliceActions'
import { PLACE_ACTIONS } from './placeActions'
import { MODEL_IMAGE_ACTIONS } from './modelImageActions'
import { AI_ACTIONS } from './aiActions'

/**
 * AI Desktop Studio's image editor as agents drive it: a picture of the project opened in its tab,
 * painted, undone, zoomed and saved, and edited by a model (`aiActions.ts`). Each button of the tab calls one of these,
 * and the keys do too. Strokes need the tab's engine, which holds the pixels: an action that paints
 * opens the tab when it is not, and waits for its pixels.
 */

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

/** A stroke of the brush, the pencil or the eraser, on the active layer. */
const painted = (
  path: string | undefined,
  points: readonly { x: number; y: number }[],
  tool: StrokeTool,
  given: BrushGiven,
) => stroked(path, [points], given, (host, brush) => host.strokeAlong(points, tool, brush))

/** How hard a blur or sharpen stroke works; what is left out is the tab’s. */
const STRENGTH = z.number().min(0).max(1).optional()

/** What `image.blurStroke` and `image.sharpenStroke` take: the brush’s disc and a strength. */
const RETOUCH_INPUT = withPath({
  layerId: LAYER_ID,
  points: POINTS,
  size: BRUSH.size,
  hardness: HARDNESS,
  strength: STRENGTH.describe('0 (nothing) to 1. Default: the tab’s (image.setTool strength)'),
})

/** What the blur and the sharpen strokes share, said once for both descriptions. */
const RETOUCH_RULES =
  'each dab reworking the layer as it stands then, what the dabs before it left included — so going over a spot again, within one call or another, piles the effect up — and laid in its place, transparency reworked with the colour (a blur softens a cut-out’s edge itself), cut to the selection when there is one. On the layer’s pixels — or, layerId left out, on its mask while the tab paints the mask (image.setTool mask). With the brush’s size and hardness and a strength, which weighs each dab (0 nothing, 1 all of it); what is left out is the tab’s. Refused where image.paintStroke is (pixels locked, a text, shape, group or adjustment layer…). One undo step; nothing is written until image.save.'

/** A blur or sharpen stroke by call, at the strength given or the tab’s. */
const retouched = (
  effect: RetouchEffect,
  { path, layerId, points, strength, ...given }: z.infer<typeof RETOUCH_INPUT>,
) => {
  const held = strength ?? toolOf(useCanvasViews.getState(), pathOf(path)).strength
  return stroked(
    path,
    [points],
    given,
    (host, brush, layer) => host.retouchAlong(points, effect, brush, held, layer),
    { layerId },
  )
}

/** What `image.setTool` takes: the tool to arm and every option of the hand. */
const SET_TOOL = withPath({
  tool: z.enum(IMAGE_TOOL_IDS).optional(),
  ...BRUSH,
  hardness: HARDNESS,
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
  ...WAND,
  gradient: z.enum(GRADIENT_KINDS).optional().describe('Which gradient the gradient tool lays'),
  reverse: z
    .boolean()
    .optional()
    .describe('true: the gradient runs from the background colour to the foreground'),
  modifyBy: z
    .number()
    .min(MIN_REFINE)
    .max(MAX_REFINE)
    .optional()
    .describe(`Picture pixels, ${MIN_REFINE} to ${MAX_REFINE}`),
  strength: STRENGTH.describe('How hard the blur and sharpen brushes work, 0 (nothing) to 1'),
  mask: z.boolean().optional().describe('true: paint the active layer’s mask'),
})

/** The options `image.setTool` sets, as the options bar and Details hand them over. */
export type ToolOptionsPatch = Omit<z.input<typeof SET_TOOL>, 'path'>

/** What the two healing strokes take: the brush’s disc alone, a heal having no strength. */
const HEAL_INPUT = RETOUCH_INPUT.omit({ strength: true })

/** What the two healing strokes share, said once for both descriptions. */
const HEAL_RULES =
  'Each dab heals what lies under it as the layer stands then, what the dabs before it healed included — along a stroke, leaving out of its surroundings what lies just ahead of it, where the flaw it follows goes on, the first dab healed again from all around once the stroke is laid — laid in its place at full strength — transparency healed with the colour, or on a layer whose transparency is locked the colour alone, each pixel keeping its alpha — and cut to the selection when there is one (fading along a feathered edge). On the layer’s pixels — or, layerId left out, on its mask while the tab paints the mask (image.setTool mask), healing its greys. With the brush’s size and hardness; what is left out is the tab’s brush. Refused where image.paintStroke is (pixels locked, a text, shape, group or adjustment layer…). One undo step; nothing is written until image.save.'

const PICTURE_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'image.open',
    title: 'actions.image.open',
    description: `Opens a picture of the project (${PICTURE_KINDS}) in its tab in the image editor, brought to the front: its layers when a matching <name>.ora sits beside a PNG, else one layer holding the picture. A .hdr or .exr (an equirectangular sky, high dynamic range) opens in floats — depth half when every channel it reads is of halves, float otherwise — its light linear and past 1 kept, shown through an exposure and a tone map (image.setView); a sky hanging it (the scene's, or a sky's tab) shows its edits live, its light handed over as painted. Also an image a glTF model carries, by the path model.listImages gives (\`Models/Car.glb#images/2.png\`): read out of the model as its pixels are stored, as the model maps them (a JPEG's EXIF orientation is not applied, nor written back), painted like any picture, and written back into it by image.save. A picture is at most ${MAX_PICTURE_SIDE} pixels a side: a larger one is refused with its size, unless reduce is true — it is then decoded reduced to the largest size that fits, its proportions kept (a layered picture as the picture it shows, its .ora left as it is), held unsaved; its file is never written: image.save writes it as a new picture beside it (see image.save). Returns what image.get returns.`,
    input: z.object({
      path: z
        .string()
        .describe(
          'A picture of the project (`Textures/Wall.png`), or an image of a glTF model (`Models/Car.glb#images/2.png`, model.listImages)',
        ),
      reduce: z
        .boolean()
        .optional()
        .describe(
          `Past ${MAX_PICTURE_SIDE} pixels a side, open it reduced to fit rather than be refused`,
        ),
    }),
    risk: 'read',
    unavailable: noProject,
    run: async ({ path, reduce }) => {
      const chosen = pathOf(path)
      await held(chosen, reduce)
      openDocument('image', chosen)
      return report(chosen)
    },
  }),
  defineAction({
    name: 'image.create',
    title: 'actions.image.create',
    description: `Creates a new PNG picture in the project from a template — texture (1024², white), transparent (1024²), sky (2048 × 1024, the 2:1 panorama a sky hangs), screen (1920 × 1080), icon (256², transparent), texture512, texture2048, and the plain maps a material reads: normal (flat, #8080ff), roughness (mid grey), mask (black) — width, height and background overriding the template's (up to ${MAX_PICTURE_SIDE} a side; background a colour or transparent). Made under a name no file holds, nor a <name>.ora beside it, and opened in the image editor. Returns its path and what image.get returns.`,
    input: z.object({
      template: ImageTemplate.default('texture'),
      name: z.string().min(1).optional().describe(`The file’s name, without extension. ${UNNAMED}`),
      folder: folderField('image'),
      width: z
        .number()
        .int()
        .min(1)
        .max(MAX_PICTURE_SIDE)
        .optional()
        .describe('Default: the template’s'),
      height: z
        .number()
        .int()
        .min(1)
        .max(MAX_PICTURE_SIDE)
        .optional()
        .describe('Default: the template’s'),
      background: z
        .union([COLOUR, z.literal('transparent')])
        .optional()
        .describe('#rrggbb or transparent. Default: the template’s'),
    }),
    risk: 'files',
    unavailable: noProject,
    run: async ({ template, name, folder, ...given }) => {
      const { width, height, background } = { ...imageStart(template), ...defined(given) }
      const where = await writeFolderFor('image', folder)
      const stem = safeFileName(name ?? templateStem('texture', template))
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
      'Describes a picture as the image editor holds it: its size in pixels, its layers bottom first (id, name, kind, visible, opacity, blend, locks, place; a group’s children, a text’s words and type — and the path it runs along —, a shape’s paint — and a path shape’s outline —, an adjustment’s values) and the active one, its guides, its vector paths (each subpath’s anchors and handles in picture pixels) and the active one (activePath), its slices (x, y, width, height) and the active one (activeSlice), the box of its selection, the crop frame drawn (cropFrame: x, y, width, height, or null), the filter being set (filtering: filter and settings, or null; image.showFilter), whether it is open and unsaved, its undo and redo steps, where image.save writes it (over a PNG, beside any other picture) and whether a <name>.ora goes beside it, the armed tool and selection mode, whether the selection is soft (softSelection: some pixels only partly selected), the wand’s options (tolerance, contiguous, antiAlias, sampleAll), the gradient the tool lays (gradient: kind, reverse), how far Image › Modify the selection reaches (modifyBy), the brush, the blur and sharpen strength, the zoom and what the view shows (rulers, guides, snapping, pixel grid; on a float picture its exposure and toneMap), its depth (bytes, or half or float: a .hdr or .exr whose light is linear and past 1) and, on a float picture, pickedLight: the light the eyedropper took last (red, green, blue, alpha; null before).',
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
      'Arms a tool of the picture’s tab and sets its options — what its tool column and options bar set: move (drag the active layer; arrows nudge it), hand (pan the view), crop (draw a frame, then image.crop applies it), selectRectangle / selectEllipse / selectLasso (draw a selection; selectionMode says how it meets the one there: replace, add, subtract, intersect), selectWand (the magic wand: a click selects the colour under it on the active layer — or, sampleAll true, on the picture as it is seen — within tolerance 0 to 255 on each channel, alpha included — contiguous true only what touches the click, false every such pixel of the layer; antiAlias true softens its edge a pixel wide; met with the selection by selectionMode too; image.selectColor selects one by call), selectQuick (the quick selection brush: a stroke grows the selection to the regions of like colour under the brush — of size — up to their edges, ⌥ or selectionMode subtract taking them away; sampleAll as the wand’s; image.quickSelect by call), shapeRectangle / shapeLine / shapeArrow / shapeEllipse / shapePolygon / shapeStar (draw a shape layer, sides for a polygon or a star), brush (soft edge), pencil (whole pixels, aliased: a 1 px pencil paints the pixel under the point), text (click to type a caption), eraser, clone (the clone stamp: ⌥-click sets where it copies from, then a stroke lays the active layer’s own pixels from there under the brush, at the offset its first press took — kept for the next strokes until the next ⌥-click; image.cloneStroke clones by call), heal (the healing brush: the same ⌥-click source and offset as the clone stamp’s, shared with it, but each dab takes only the detail from there and the light and colour of the ring around it, so the repair melts in; image.healStroke by call), spotHeal (the spot healing brush: no source, each dab fills dust, a spot or a scratch from its surroundings; image.spotHealStroke by call), blur / sharpen (a stroke softens, or brings out the detail of, the active layer’s pixels under the brush, each dab weighed by strength 0 to 1 — read as they stand at each dab, so going over a spot again keeps adding; image.blurStroke and image.sharpenStroke by call), fill (the bucket: fills the layer or the selection), gradient (a drag lays a gradient from the foreground to the background colour over the layer or the selection, at the brush’s opacity — gradient says which: linear, radial, angle, reflected, diamond; reverse true runs it from the background to the foreground; Shift holds it to 45°; image.gradient lays one by call), picker (the eyedropper: takes the colour under the pointer), pen (draws the active vector path as Photoshop’s pen: a click lays a corner anchor, a drag a smooth one pulling its handles — ⌥ during the drag breaks them —, a click on the subpath’s first anchor closes it, Esc ends it; with none under way a click on a segment adds an anchor, on an anchor deletes it, on the last anchor of an open subpath draws on from it; ⌥ on an anchor makes it a corner or pulls fresh handles, ⌘ selects an anchor (⇧⌘ adds one or takes it out) and drags the selected ones, or a handle, and Delete deletes the selected anchors (image.moveAnchors, image.removeAnchors by call); with no path active it edits the active shape layer’s outline, a live shape becoming a path; ⇧ holds to 45°; image.addPath and image.setPath by call; stroked with the brush’s size, hardness and opacity by image.strokePath), slice (draws a slice, pulls the active one by its grips, moves one by its inside; image.addSlice by call), textPath (a click on a vector path sets a caption along it, typed at once; image.addTextOnPath by call). modifyBy: how far Image › Modify the selection reaches, in picture pixels (image.modifySelection by). The brush: size, hardness (brush, clone stamp, healing brushes, blur and sharpen only), opacity (not the healing brushes, blur or sharpen), color; resize steps the size one notch larger or smaller, as [ and ] do. mask true: the brush, pencil, eraser, clone stamp, healing brushes, blur, sharpen, bucket and gradient paint the active layer’s mask in greys (the colour’s grey; the eraser paints the background colour’s grey — white, which shows, by default; the clone stamp copies the mask’s own greys, the healing brushes heal them, the blur and the sharpen rework them) — false, its pixels again. Session state: not an undo step, not saved. Returns what image.get returns.',
    input: SET_TOOL,
    risk: 'read',
    unavailable: noProject,
    run: ({
      path,
      tool,
      resize,
      selectionMode,
      sides,
      tolerance,
      contiguous,
      antiAlias,
      sampleAll,
      gradient,
      reverse,
      modifyBy,
      strength,
      mask,
      ...given
    }) => {
      const chosen = openPathOf(path)
      const views = useCanvasViews.getState()
      if (mask === true) needActiveMask(chosen)
      if (tool) views.setTool(chosen, tool)
      views.setToolOptions(chosen, {
        selectionMode,
        sides,
        tolerance,
        contiguous,
        antiAlias,
        sampleAll,
        gradient,
        reverse,
        modifyBy,
        strength,
        paintsMask: mask,
      })
      const brush = brushWith(chosen, given)
      views.setBrush(chosen, resize ? resizedBrush(brush, resize) : brush)
      return report(chosen)
    },
  }),
  defineAction({
    name: 'image.paintStroke',
    title: 'actions.image.paintStroke',
    description:
      'Paints one stroke on the active layer of a picture, along points in picture pixels — with the brush (soft edge, by hardness) or the pencil (whole pixels, aliased — a 1 px pencil paints the pixel under each dab), in a colour, size and opacity; what is left out is the tab’s brush. One undo step; nothing is written until image.save.',
    input: withPath({
      points: POINTS,
      tool: z.enum(['brush', 'pencil']).optional().describe('Default brush'),
      ...BRUSH,
      hardness: HARDNESS.describe('0 feathered to 1 hard; brush only'),
      color: COLOUR.optional(),
    }),
    risk: 'edit',
    unavailable: noProject,
    run: ({ path, points, tool = 'brush', ...given }) => painted(path, points, tool, given),
  }),
  defineAction({
    name: 'image.cloneStroke',
    title: 'actions.image.cloneStroke',
    description:
      'Clones pixels of a layer of a picture (default the active one) along one stroke, as the clone stamp does under the hand: along points (picture pixels), the first point lays what stands at source, each other what stands as far from it — each pixel takes what its source held when the stroke last laid a dab over it, what the stroke laid before included (cloned again), and keeps it after; laid over the layer at the brush’s opacity once for the whole stroke, cut to the selection when there is one. On the layer’s pixels — or, layerId left out, on its mask while the tab paints the mask (image.setTool mask), copying the mask’s own greys. With the brush’s size, hardness and opacity; what is left out is the tab’s brush. Refused where image.paintStroke is (pixels locked, a text, shape, group or adjustment layer…). One undo step; nothing is written until image.save.',
    input: withPath({
      layerId: LAYER_ID,
      source: POINT.describe('Where the first point copies from, in picture pixels'),
      points: POINTS,
      ...BRUSH,
      hardness: HARDNESS,
    }),
    risk: 'edit',
    unavailable: noProject,
    run: ({ path, layerId, source, points, ...given }) =>
      stroked(
        path,
        [points],
        given,
        (host, brush, layer) => host.cloneAlong(points, source, brush, layer),
        { layerId },
      ),
  }),
  defineAction({
    name: 'image.healStroke',
    title: 'actions.image.healStroke',
    description: `Heals a layer of a picture (default the active one) along one stroke from a source, as the healing brush does under the hand: along points (picture pixels), the first point’s dab takes its detail — grain, texture, lines — from what stands at source, each other from what stands as far from it — as it stood before the stroke, never what the stroke itself laid there — and its light and colour from the ring of pixels just around it, so the repair melts into the place it covers (each dab a Poisson repair: the source plus the smooth correction that meets its surroundings). To hide a blemish on skin, a stain on a wall, a seam: source a clean place of the same texture. ${HEAL_RULES}`,
    input: HEAL_INPUT.extend({
      source: POINT.describe(
        'Where the first point takes its detail from, in picture pixels — the brush there and the ring of pixels just around it must lie wholly on the layer’s pixels',
      ),
    }),
    risk: 'edit',
    unavailable: noProject,
    run: ({ path, layerId, source, points, ...given }) =>
      stroked(
        path,
        [points],
        given,
        (host, brush, layer) => host.healAlong(points, source, brush, layer),
        { layerId },
      ),
  }),
  defineAction({
    name: 'image.spotHealStroke',
    title: 'actions.image.spotHealStroke',
    description: `Removes small flaws — dust, spots, specks, scratches, a stray hair — from a layer of a picture (default the active one) along one stroke, as the spot healing brush does under the hand, with no source to give: each dab along points (picture pixels) is filled from its surroundings — the light and colour of the ring of pixels just around it, the grain of the nearby patch whose own ring looks most like it (one of eight, a brush’s width or so away, within the picture, never the one ahead on the stroke’s way, where a scratch it follows would be copied back; chosen at the first dabs and kept along the stroke). One point removes one spot: give a size a little larger than the flaw; give a scratch one stroke along it, its points along the scratch. ${HEAL_RULES}`,
    input: HEAL_INPUT,
    risk: 'edit',
    unavailable: noProject,
    run: ({ path, layerId, points, ...given }) =>
      stroked(
        path,
        [points],
        given,
        (host, brush, layer) => host.spotHealAlong(points, brush, layer),
        { layerId },
      ),
  }),
  defineAction({
    name: 'image.blurStroke',
    title: 'actions.image.blurStroke',
    description: `Blurs a layer of a picture (default the active one) along one stroke, as the blur brush does under the hand: the pixels under the brush along points (picture pixels) softened — one pass at strength 1 spreads them over about half the brush’s radius — ${RETOUCH_RULES}`,
    input: RETOUCH_INPUT,
    risk: 'edit',
    unavailable: noProject,
    run: input => retouched('blur', input),
  }),
  defineAction({
    name: 'image.sharpenStroke',
    title: 'actions.image.sharpenStroke',
    description: `Sharpens a layer of a picture (default the active one) along one stroke, as the sharpen brush does under the hand: the detail of the pixels under the brush along points (picture pixels) brought out — each pixel pushed from its blurred neighbourhood, its difference from it about doubled over one pass at strength 1 (as Unsharp Mask at 100 %); differences of a level or less, the rounding of a smooth gradient, are left alone — ${RETOUCH_RULES}`,
    input: RETOUCH_INPUT,
    risk: 'edit',
    unavailable: noProject,
    run: input => retouched('sharpen', input),
  }),
  defineAction({
    name: 'image.erase',
    title: 'actions.image.erase',
    description:
      'Erases along points of a picture (picture pixels) back to transparency on its active layer, with a size and an opacity — what the eraser does under the hand, in whole pixels as the pencil paints. On a mask (image.setTool mask) it paints the grey of the tab’s background colour (image.setColors; white, which shows, by default), and on a layer whose transparency is locked it paints the background colour where the layer has something, its transparency kept. One undo step; nothing is written until image.save.',
    input: withPath({ points: POINTS, ...BRUSH }),
    risk: 'edit',
    unavailable: noProject,
    run: ({ path, points, ...given }) => painted(path, points, 'eraser', given),
  }),
  defineAction({
    name: 'image.undo',
    title: 'actions.image.undo',
    description:
      'Undoes the last edit of a picture — a stroke, a layer added, set, merged, a crop, a guide… (⌘Z in its tab), pixels included, once a gesture by hand in the tab is over. When a step cannot be undone — the pixels kept for it gone, past the memory the picture keeps for undo —, `stopped` says so, and it stays done, leaving the history with the steps under it.',
    input: withPath({}),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path }) => {
      const chosen = openPathOf(path)
      await handsOff(chosen)
      const moved = canvasSteps.undo(chosen)
      return { undone: moved === 'moved', ...stoppedBy(chosen, moved), ...(await report(chosen)) }
    },
  }),
  defineAction({
    name: 'image.redo',
    title: 'actions.image.redo',
    description:
      'Redoes the last undone edit of a picture (⇧⌘Z in its tab), once a gesture by hand in the tab is over. When a step cannot be redone, `stopped` says so, and it leaves the history with the steps after it.',
    input: withPath({}),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path }) => {
      const chosen = openPathOf(path)
      await handsOff(chosen)
      const moved = canvasSteps.redo(chosen)
      return { redone: moved === 'moved', ...stoppedBy(chosen, moved), ...(await report(chosen)) }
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
    description: `Writes a picture as its tab shows it (⌘S): a PNG over itself; a float picture (.hdr, .exr) over itself in its own format — a .hdr in Radiance RGBE, a .exr in OpenEXR (zip) laid out as it was read: its channels each in its own type (half or float), an alpha kept even when opaque, a grey Y staying one, its data and display windows; the channels the editor does not read (a depth, a render pass) are not kept, which the log says — its light past 1 kept as it is, never through the view's exposure or tone map, its layers merged in the file (no .ora: an OpenRaster holds bytes), written off the page's thread. The picture decides, never its name: a float picture renamed to another extension, or a picture of bytes renamed .hdr or .exr, is refused with the reason — rename it back to save it; any other picture (${PICTURE_KINDS}) as a new PNG beside it, which its tab then follows — the source is left as it was. When the picture holds more than one plain layer (or guides, a moved or hidden layer…), its layers also go into an OpenRaster <name>.ora beside the PNG, which reopens with it; a <name>.ora there that holds another picture's layers is never written over: the PNG then goes beside too, under a name free for both. What wears the picture in the scene — a mesh's map, a material file's picture, a terrain's ground, a sky — shows it at once, as it shows unsaved edits live meanwhile; a picture saved beside its source whose tab followed the new PNG makes every project file that named the source (scenes, materials, skies) name that PNG — not when a tab already held it. A picture opened reduced (image.open reduce) is never written over its own file, nor its .ora: its first save writes a new picture beside it, <name>-${MAX_PICTURE_SIDE}.png (<name>-${MAX_PICTURE_SIDE} 2.png, then 3… when that name or its .ora is taken; a .hdr or .exr in its own format; a model's image beside its model, <model> <index>-${MAX_PICTURE_SIDE}.png, the model left as it is), with its own .ora when it has layers; its tab follows that file, the log says where it went and why, and what named the original goes on naming it. Returns where the picture now is (path: the new PNG once its tab followed; the source when a tab already held that PNG, which leaves the source unsaved), the PNG written (png) and the .ora (layers) — or written false when there was nothing unsaved. An image of a glTF model (\`Models/Car.glb#images/2.png\`) not opened reduced is written back into its model in its own kind — a PNG as a PNG, a JPEG or a WebP re-encoded as such —, its layers flattened (the model holds the picture alone): the .glb packed again around it (every other byte kept), a .gltf's data address or buffer rewritten, or the picture the .gltf names beside it written over, as any picture of the project is (an image kept in a .bin file the .gltf's meshes share is refused: model.listImages says which). Refused, nothing written, when the image is no longer of the kind its path says (the model replaced meanwhile), or when the browser encodes another kind than the one asked (Safari answers a PNG for a WebP). Every model compiled from that file, wherever it was compiled to, keeps its .glb or .gltf as it first was (character.restoreSource on any of them takes it back; a picture beside it is not kept) — refused before anything is written when no compile can run —, and is compiled again; a material or a motion's notify saved into the same file at once waits its turn: the scene shows the new picture once those compiles are done (compile.wait), the engine having no way to change a compiled model's picture in place. Returns path, the model file written (model) and compiles: one per model compiled from that file, its manifest (model) with the job started for compile.wait (job), or the error that kept it from compiling (error) — empty when no model is compiled from the file.`,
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
  ...STYLE_ACTIONS,
  ...SELECTION_ACTIONS,
  ...DRAW_ACTIONS,
  ...FILTER_ACTIONS,
  ...TRANSFORM_ACTIONS,
  ...PATH_ACTIONS,
  ...SLICE_ACTIONS,
  ...PLACE_ACTIONS,
  ...MODEL_IMAGE_ACTIONS,
  ...AI_ACTIONS,
]
