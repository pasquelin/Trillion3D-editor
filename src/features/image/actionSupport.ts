import { z } from 'zod'
import { colourOf, HEX_COLOR, packedColour } from '@shared/domain/color'
import { defined } from '@shared/guards'
import { editContext } from '@/core/actions/registry'
import { commandId, composed, type Command } from '@/core/history'
import { settingsOf } from '@/engines/canvas/adjustmentParams'
import type { StructurePort } from '@/engines/canvas/commandsSurfaces'
import type { PaintSurface } from '@/engines/canvas/canvasEngineSupport1'
import type { Point } from '@/engines/core/geometry'
import type { PaintRefusal } from '@/engines/canvas/paintRule'
import { BRUSH_SIZE, dabsAlong, type BrushSettings } from '@/engines/canvas/brush'
import { isSoftSelection, selectionBounds } from '@/engines/canvas/canvasSelection'
import { MAX_TOLERANCE } from '@/engines/canvas/wand'
import {
  adjustmentsOf,
  allLayers,
  folded,
  folds,
  holdsAdjustments,
  isGroup,
  holdsPixels,
  layerById,
  pickedInOrder,
  type CanvasState,
  type Layer,
  type LayerAdjustment,
} from '@/engines/canvas/canvasState'
import { ENTRY_WORD, type EntryField, type EntryOf } from '@/engines/canvas/commands'
import { stylesReport } from '@/engines/canvas/layerStyles'
import { documentId, frontPathOf, openDocument, openDocumentIds } from '@/features/shell/documents'
import {
  armCanvasLayer,
  canvasEntryOf,
  isCanvasDirty,
  revealCanvasLayer,
  runCanvasCommand,
  stoppedWords,
  useCanvases,
  type CanvasMove,
} from '@/stores/canvases'
import {
  activeOf,
  canvasViewOf,
  pickedLightOf,
  cropFrameOf,
  filteringOf,
  pickedAdjustmentOf,
  pickedStyleOf,
  picksOf,
  selectionOf,
  toolOf,
  useCanvasViews,
  type PartPick,
} from '@/stores/canvasViews'
import { isPaintedPicture } from '@/model/project'
import { modelImageFile, isModelImage } from '@/model/modelImage'
import { projectFs } from '@/stores/project'
import { normalizePath } from '@/vfs/types'
import { canvasHost, followPicture, readyCanvasHost, type CanvasHost } from './canvasHosts'
import { ensurePicture, MAX_PICTURE_SIDE, readPictureStack } from './imageFiles'
import { modelPictureKind } from './modelPictures'
import {
  cleared,
  GESTURE_WAIT,
  holdsLight,
  maskRefusal,
  throwRefusal,
  type PictureOperationId,
} from './layerRules'
import { structurePort } from './structurePort'
import { PICTURE_KINDS } from './pictureKinds'

/**
 * What every image action shares: which picture it means, how it waits for its engine, how it
 * runs one undo step, and what it answers. The actions themselves are in `actions.ts` (the
 * picture, the brush, the view), `layerActions.ts`, `selectionActions.ts` and `drawActions.ts`.
 */

const PATH = z
  .string()
  .optional()
  .describe(
    `A picture of the project (\`Textures/Wall.png\`; ${PICTURE_KINDS}), or an image inside a glTF model by the path model.listImages gives (\`Models/Car.glb#images/0.png\`). Default: the picture whose tab is in front.`,
  )

export const COLOUR = z.string().regex(HEX_COLOR, 'a colour as #rrggbb')

/** A position in picture pixels, bounded as no picture can need more. */
export const COORDINATE = z
  .number()
  .min(-MAX_PICTURE_SIDE)
  .max(2 * MAX_PICTURE_SIDE)

/** A point in picture pixels. */
export const POINT = z.object({ x: COORDINATE, y: COORDINATE })

/** A length in picture pixels: at least one, at most the largest picture. */
export const SIDE = z.number().min(1).max(MAX_PICTURE_SIDE)

/** A rectangle in picture pixels whose four numbers may each be left out. */
export const OPTIONAL_RECT = {
  x: COORDINATE.optional(),
  y: COORDINATE.optional(),
  width: SIDE.optional(),
  height: SIDE.optional(),
}

export const LAYER_ID = z
  .string()
  .optional()
  .describe('A layer’s id (image.get lists them). Default: the active layer')

/**
 * The layers of an action on several: one, several in one undo step, or — both left out — the
 * selected ones (`image.get` selectedLayerIds: the active layer alone unless more are picked).
 */
export const SOME_LAYERS = {
  layerId: z.string().optional().describe('One layer’s id (image.get lists them)'),
  layerIds: z
    .array(z.string())
    .min(1)
    .optional()
    .describe('Several layers’ ids, acted on together in one undo step'),
}

/** The brush an agent may set, each value optional: what it leaves out is the tab’s own. */
export const BRUSH = {
  size: z
    .number()
    .min(BRUSH_SIZE.min)
    .max(BRUSH_SIZE.max)
    .optional()
    .describe(`Diameter in picture pixels, ${BRUSH_SIZE.min} to ${BRUSH_SIZE.max}`),
  opacity: z.number().min(0).max(1).optional().describe('0 to 1'),
}

/** How soft the edge of a disc is, for the tools that feather one; left out, the tab's. */
export const HARDNESS = z.number().min(0).max(1).optional().describe('0 feathered to 1 hard')

/** The magic wand's options, armed by `image.setTool` and taken by `image.selectColor`. */
export const WAND = {
  tolerance: z
    .number()
    .int()
    .min(0)
    .max(MAX_TOLERANCE)
    .optional()
    .describe(
      `How far each channel (alpha included) may differ from the clicked colour, 0 (exact) to ${MAX_TOLERANCE} (all)`,
    ),
  contiguous: z
    .boolean()
    .optional()
    .describe('true: only what touches the clicked pixel; false: every such pixel of the layer'),
  antiAlias: z
    .boolean()
    .optional()
    .describe(
      'true: an edge softened one pixel wide, which a stroke, a fill or a clear then fades along (as Photoshop’s anti-alias); false: a hard edge',
    ),
  sampleAll: z
    .boolean()
    .optional()
    .describe(
      'true: read the picture as it is seen — every layer, every adjustment — rather than the layer alone (also the quick selection’s)',
    ),
}

export const withPath = <T extends z.ZodRawShape>(shape: T) => z.object({ path: PATH, ...shape })

/** The picture an action means: the one named, or the picture tab in front. */
export function pathOf(path: string | undefined): string {
  const chosen = path ? normalizePath(path) : frontPathOf('image')
  if (!chosen)
    throw new Error('No picture tab is in front: pass path (a picture of the project, Textures/…)')
  // A model's image of a kind it cannot paint says why (`modelPictureKind`).
  if (isModelImage(chosen)) modelPictureKind(chosen)
  if (!isPaintedPicture(chosen))
    throw new Error(`${chosen} is not a picture the image editor opens (${PICTURE_KINDS})`)
  return chosen
}

/**
 * The picture an action of its tab's session means — its tool, colours, view and zoom: one held
 * open, never a path the editor holds nothing for, whose state would outlive every tab.
 */
export function openPathOf(path: string | undefined): string {
  const chosen = pathOf(path)
  if (!canvasEntryOf(chosen)) throw new Error(`${chosen} is not open: image.open it first`)
  return chosen
}

/**
 * The picture read and held, as its tab will show it: what opening and painting start from —
 * reduced past the largest side when `reduce` (`ensurePicture`), else refused there.
 */
export async function held(path: string, reduce = false): Promise<void> {
  // A model's image stands with its model: the image in it is looked for as it is read, which
  // says what is wrong (`readModelPicture`).
  if ((await projectFs().stat(modelImageFile(path)))?.kind !== 'file')
    throw new Error(`No picture at ${path}`)
  await ensurePicture(path, reduce)
}

/** A picture's engine holding every pixel, and where the picture is now (`at`). */
type PictureEngine = {
  /** Its engine, holding every pixel. */
  host: CanvasHost
  /** Where the picture is now: a save beside or a rename may move it while a caller waits. */
  at: () => string
}

/**
 * The engine holding the pixels of the picture an action means (`pathOf`): its tab opened when
 * none is — left where it is when one is, an agent's edit does not pull a background tab forward —
 * and its pixels waited for. Every edit goes through it: an edit lands in the tab that shows it,
 * and its pixels may change with it.
 */
export async function engineOf(path?: string): Promise<PictureEngine> {
  const chosen = pathOf(path)
  // Held already, its file is not looked for again: a save beside landing during that look would
  // leave the source unheld, and it would be read back in as a picture of its own.
  if (!canvasEntryOf(chosen)) await held(chosen)
  // Bound once held, never before: a picture follows its file by its reading, which one not read
  // yet does not have — bound earlier, every path read after the wait was the first one.
  const at = followPicture(chosen)
  if (!openDocumentIds().includes(documentId('image', at()))) openDocument('image', at())
  return { host: await readyCanvasHost(at()), at }
}

/** The stack of a held picture. */
export function stackOf(path: string): CanvasState {
  const state = canvasEntryOf(path)?.state
  if (!state) throw new Error(`${path} is not open: image.open it first`)
  return state
}

/** The active layer's mask, which painting it and showing it alone both need: refused without. */
export function needActiveMask(path: string): void {
  const state = stackOf(path)
  const active = layerById(state, state.activeLayerId)
  throwRefusal(maskRefusal(active), active)
}

/**
 * Refuses `what` — what only a float picture has (`holdsLight`): its view's exposure and tone map, a
 * caption's or a shape's intensity — on a picture of bytes, whose white is the most light it holds.
 */
export function needFloats(path: string, what: string): void {
  if (!holdsLight(stackOf(path)))
    throw new Error(
      `${path} holds bytes, white the most light it shows: ${what} is for a float picture (.hdr, .exr)`,
    )
}

/** The layer an action names, or the active one; said with the ids there are when missing. */
export function layerOf(path: string, layerId: string | undefined): Layer {
  const state = stackOf(path)
  const id = layerId ?? state.activeLayerId
  const layer = layerById(state, id)
  if (layer) return layer
  const ids = allLayers(state.layers)
    .map(one => `${one.id} (${one.name})`)
    .join(', ')
  throw new Error(
    id === null
      ? `No layer is active in ${path}: pass layerId (${ids})`
      : `No layer ${id} in ${path}: its layers are ${ids}`,
  )
}

export const PATH_ID = z
  .string()
  .optional()
  .describe('A vector path’s id (image.get lists paths). Default: the active path (activePath)')

/** How an action speaks of each list's entries: one of them, and how one is made. */
const ENTRY_WORDS: Record<EntryField, { one: string; made: string }> = {
  paths: { one: 'vector path', made: 'draw one with the pen' },
  slices: { one: 'slice', made: 'draw one with the slice tool' },
}

/**
 * The entry of a list an action names — a vector path, a slice — or the active one; said with the
 * ids there are when missing. Read off the stack as it stands, so a call after an edit reads it.
 */
export function entryOf<F extends EntryField>(
  field: F,
  path: string,
  id: string | undefined,
): EntryOf<F> {
  const state = stackOf(path)
  const wanted = id ?? activeOf(useCanvasViews.getState(), path, field, state)
  const list: readonly EntryOf<F>[] = state[field]
  const found = list.find(one => one.id === wanted)
  if (found) return found
  const { one, made } = ENTRY_WORDS[field]
  const ids = list.map(entry => `${entry.id} (${entry.name})`).join(', ') || 'none'
  throw new Error(
    wanted === null
      ? `No ${one} is active in ${path}: pass ${ENTRY_WORD[field]}Id (its ${field}: ${ids}), or ${made}`
      : `No ${one} ${wanted} in ${path}: its ${field} are ${ids}`,
  )
}

/** The layers picked in a held picture's Layers panel, the active one last (`picksOf`). */
export function pickedOf(path: string): readonly string[] {
  return picksOf(useCanvasViews.getState(), path, stackOf(path))
}

/**
 * Picks layers of a held picture, arming the last: what Details and the brush then act on — the
 * layer itself, not a style or an adjustment of it a click had picked before.
 */
export function pickLayers(path: string, layerIds: readonly string[]): void {
  const armed = layerIds.at(-1)
  if (armed === undefined) return
  armCanvasLayer(path, armed)
  const views = useCanvasViews.getState()
  views.setPickedLayers(path, layerIds)
  views.setPickedPart(path, null)
}

/**
 * A style or an adjustment of `layerId` picked, its layer armed alone: what Details then shows, as
 * a click on its row does — its row shown, every fold over it opened.
 */
export function pickPart(path: string, layerId: string, part: PartPick): void {
  pickLayers(path, [layerId])
  revealCanvasLayer(path, layerId)
  useCanvasViews.getState().setPickedPart(path, part)
}

/**
 * The layers an action on several names — `layerIds`, else `layerId` alone, else those picked —
 * as named. An id the picture does not hold is refused with the ids it does.
 */
export function namedLayers(
  path: string,
  layerId: string | undefined,
  layerIds: readonly string[] | undefined,
): Layer[] {
  if (layerId !== undefined && layerIds !== undefined)
    throw new Error('Pass layerId for one layer or layerIds for several, not both')
  const ids = layerIds ?? (layerId === undefined ? pickedOf(path) : [layerId])
  return ids.map(id => layerOf(path, id))
}

/**
 * The same bottom first as they are drawn, one inside a group named with it left to the group:
 * deleting, copying or moving both would do it twice.
 */
export function layersOf(
  path: string,
  layerId: string | undefined,
  layerIds: readonly string[] | undefined,
): Layer[] {
  return pickedInOrder(
    stackOf(path),
    namedLayers(path, layerId, layerIds).map(layer => layer.id),
  )
}

/**
 * The layers an operation of the stack acts on, of those an action names (`namedLayers`) — taken
 * and refused as its rows are greyed (`cleared`).
 */
export const operands = (
  operation: PictureOperationId,
  path: string,
  layerId: string | undefined,
  layerIds: readonly string[] | undefined,
): readonly Layer[] =>
  cleared(operation, path, stackOf(path), { layers: namedLayers(path, layerId, layerIds) }).layers

/** Where a fill, a gradient or a filter by call lands: the layer, and its pixels or its mask. */
type Poured = { layerId: string; surface: PaintSurface }

/**
 * What the bucket, the gradient and the filters by call share: the layer named (default the active
 * one) refused as `operation` is, the hand let go of the tab — the call lands after its drag, a
 * step of its own — then `lay`, refused naming the layer. Unnamed, the layer's mask while the tab
 * paints it, as the tools do by hand.
 */
export async function poured(
  operation: PictureOperationId,
  path: string | undefined,
  layerId: string | undefined,
  lay: (host: CanvasHost, chosen: string, aim: Poured) => PaintRefusal | null,
) {
  const { host, at } = await engineOf(path)
  const layer = layerOf(at(), layerId)
  const named = layerId === undefined ? {} : { layer }
  const { surface } = cleared(operation, at(), stackOf(at()), named)
  await host.handsFree(GESTURE_WAIT)
  const chosen = at()
  throwRefusal(lay(host, chosen, { layerId: layer.id, surface }), layer)
  return report(chosen)
}

/** The commands of several layers as one undo step: the command itself when there is one. */
export function together(
  kind: string,
  layers: readonly Layer[],
  parts: readonly Command<CanvasState>[],
): Command<CanvasState> {
  const [only] = parts
  if (only && parts.length === 1) return only
  const ids = layers.map(layer => layer.id)
  return composed(commandId(kind, ids), parts)
}

/** What an edit of a picture works with, once its engine holds every pixel (`editing`). */
type Editing = PictureEngine & {
  /** Its stack now. */
  stack: () => CanvasState
  /** The engine's half of a structural edit, following the picture. */
  port: StructurePort
  /**
   * Its one undo step, built from the stack as it stands when it is written; refused — nothing
   * pushed — with the sentence an agent reads.
   */
  step: (command: (state: CanvasState) => Command<CanvasState>, refusal: string) => void
}

/**
 * How an edit starts, called at the very top of its `run`: a field's gesture (a slider dragged in
 * Details) is held by the registry only until the run's first await, so it is taken before this
 * waits for the picture's engine — once. Written inside that gesture, the steps of one drag merge
 * into one ⌘Z.
 */
export async function editing(path: string | undefined): Promise<Editing> {
  const within = editContext()
  const { host, at } = await engineOf(path)
  await handsOff(at())
  return {
    at,
    host,
    stack: () => stackOf(at()),
    port: structurePort(at),
    step: (command, refusal) => {
      const now = at()
      const state = canvasEntryOf(now)?.state
      const pushed = state !== undefined && within(() => runCanvasCommand(now, command(state)))
      if (!pushed) throw new Error(refusal)
    },
  }
}

/**
 * Why a move of `path`'s history stopped short, as the log says it, for an agent's answer: a ⌘Z
 * that only emptied the list would read as one with nothing to undo.
 */
export const stoppedBy = (path: string, moved: CanvasMove): { stopped?: string } =>
  moved === 'stopped' ? { stopped: stoppedWords(path, 'en') } : {}

/**
 * Waits for the hand to let go of `path`'s tab (`handsFree`) — refused once `GESTURE_WAIT` is over
 * —, as a stroke by call waits: a move along the history or a structural edit run over a stroke
 * under way had the stroke lay its press-time pixels back over what it changed, the undone stroke
 * showing again under the brush.
 */
export async function handsOff(path: string): Promise<void> {
  const host = canvasHost(path)
  if (host && !(await host.handsFree(GESTURE_WAIT)))
    throw new Error(
      `${path}: a gesture by hand in its tab was still under way after ${GESTURE_WAIT / 1000} s — try again once it is over`,
    )
}

/** What a call may lay over the tab's brush: any of its settings, the colour as #rrggbb. */
export type BrushGiven = Partial<Omit<BrushSettings, 'color'>> & { color?: string }

/** The tab's brush with what the call names laid over it. */
export function brushWith(path: string, given: BrushGiven): BrushSettings {
  const held = toolOf(useCanvasViews.getState(), path).brush
  const { color, ...rest } = given
  const packed = color === undefined ? null : packedColour(color)
  return { ...held, ...defined({ ...rest, color: packed ?? undefined }) }
}

/** The most points one stroke by call may run through, and the most dabs it may lay along them. */
export const MAX_STROKE_POINTS = 10_000
export const MAX_STROKE_DABS = 50_000

/** The runs of one stroke by call: a drag each — one for a stroke, a path's subpaths for it. */
type Runs = readonly (readonly Point[])[]

/**
 * Refuses a stroke by call the picture cannot take: more points or more dabs than one call lays —
 * each is work on the page's own thread — or a point further past its edge than the brush reaches,
 * which no hand gives. Said with what is accepted, so the agent can split it.
 */
function checkedStroke(path: string, runs: Runs, size: number): void {
  const state = canvasEntryOf(path)?.state
  if (!state) return
  const points = runs.reduce((count, run) => count + run.length, 0)
  if (points > MAX_STROKE_POINTS)
    throw new Error(
      `This stroke runs through ${points} points, more than the ${MAX_STROKE_POINTS} one call takes. Split it into several calls`,
    )
  const { width, height } = state
  const outside = ({ x, y }: Point): boolean =>
    x < -size || y < -size || x > width + size || y > height + size
  const stray = runs.flat().find(outside)
  if (stray)
    throw new Error(
      `The point (${stray.x}, ${stray.y}) is outside ${path}: it is ${width} × ${height}, and a stroke may reach ${size} pixels (the brush size) past its edges — x from ${-size} to ${width + size}, y from ${-size} to ${height + size}`,
    )
  let dabs = 0
  for (const run of runs) dabs += dabsAlong(run, size, MAX_STROKE_DABS + 1 - dabs)
  if (dabs > MAX_STROKE_DABS)
    throw new Error(
      `This stroke would lay more than ${MAX_STROKE_DABS} dabs (one every quarter of the brush size, ${size} px), the most one call lays. Split it into several calls, or paint with a larger size`,
    )
}

/**
 * A stroke by call, on the layer `layerId` names (default the active one): laid once the hand lets
 * go of the tab, and refused naming the layer — where the engine refuses it, by the rule a stroke
 * by hand is held to. `lay` is what the engine is asked for. The points a call passes are bounded
 * (`checkedStroke`); a path the picture holds, `stored`, is stroked whole, as the menu strokes it.
 */
export async function stroked(
  path: string | undefined,
  runs: Runs,
  given: BrushGiven,
  lay: (host: CanvasHost, brush: BrushSettings, layerId: string | null) => PaintRefusal | null,
  { layerId, stored = false }: { layerId?: string; stored?: boolean } = {},
) {
  const { host, at } = await engineOf(path)
  const named = layerId === undefined ? null : layerOf(at(), layerId)
  const brush = brushWith(at(), given)
  if (!stored) checkedStroke(at(), runs, brush.size)
  // A drag by hand in its tab is let finish: the stroke lands after it, a step of its own.
  await host.handsFree(GESTURE_WAIT)
  const refused = lay(host, brush, named?.id ?? null)
  const chosen = at()
  const state = stackOf(chosen)
  throwRefusal(refused, named ?? layerById(state, state.activeLayerId))
  return report(chosen)
}

/** The adjustment picked in the Layers panel, as `image.setAdjustment` names it. */
function pickedAdjustmentId(
  views: Parameters<typeof pickedAdjustmentOf>[0],
  path: string,
  state: CanvasState,
): { layerId: string; adjustmentId: string } | null {
  const picked = pickedAdjustmentOf(views, path, state)
  return picked && { layerId: picked.layer.id, adjustmentId: picked.adjustment.id }
}

/** An adjustment as an agent reads it: its kind's settings, by `image.setAdjustment`'s names. */
const adjustmentReport = ({ id, kind, visible, opacity, params }: LayerAdjustment) => ({
  id,
  kind,
  visible,
  opacity,
  settings: settingsOf(kind, params),
})

/** The colours a call may name, as #rrggbb: what a gradient runs between, and Clouds. */
export type ColourNames = { foreground?: string; background?: string }

/** The colours a call names, packed, else the tab's foreground (the brush's) and background. */
export function coloursOf(
  path: string,
  { foreground, background }: ColourNames = {},
): { foreground: number; background: number } {
  const given = background === undefined ? null : packedColour(background)
  return {
    foreground: brushWith(path, { color: foreground }).color,
    background: given ?? toolOf(useCanvasViews.getState(), path).background,
  }
}

/** A layer as an agent reads it: what every kind has, then what its own kind adds. */
function layerReport(layer: Layer): Record<string, unknown> {
  const base = {
    id: layer.id,
    name: layer.name,
    kind: layer.kind,
    visible: layer.visible,
    opacity: layer.opacity,
    fillOpacity: layer.fillOpacity,
    blend: layer.blend,
    locked: layer.locked,
    x: layer.transform.x,
    y: layer.transform.y,
    mask: layer.mask ?? null,
    // Its adjustments bottom first, the order they grade it in, folded in the Layers panel or not.
    ...(holdsAdjustments(layer) && {
      adjustments: adjustmentsOf(layer).map(adjustmentReport),
      ...(folds(layer) && !isGroup(layer) && { collapsed: folded(layer) }),
    }),
    // Its styles by kind, each with its switch and the settings it reads (image.setLayerStyle).
    ...(holdsPixels(layer) ? { styles: stylesReport(layer.styles) } : {}),
  }
  if (layer.kind === 'group')
    return { ...base, collapsed: layer.collapsed, children: layer.children.map(layerReport) }
  if (layer.kind === 'text')
    return {
      ...base,
      text: layer.text,
      font: layer.font.family,
      size: layer.size,
      color: colourOf(layer.color),
      align: layer.align,
      box: layer.box,
      // The path its words run along, in its own space, from `offset` on its `side`; null: straight.
      along: layer.along ?? null,
    }
  if (layer.kind === 'shape')
    return {
      ...base,
      shape: layer.shape,
      sides: layer.sides,
      fill: layer.fill === null ? null : colourOf(layer.fill),
      stroke: layer.stroke && { color: colourOf(layer.stroke.color), width: layer.stroke.width },
      // A path made a shape: its outline, in the layer's own space.
      ...(layer.subpaths && { subpaths: layer.subpaths }),
    }
  if (layer.kind === 'adjustment')
    // The settings its kind reads, by `image.setAdjustment`'s names: levels and curves by
    // channel, the black & white mix by hue.
    return {
      ...base,
      adjustment: layer.adjustment,
      settings: settingsOf(layer.adjustment, layer.params),
    }
  return base
}

/** The filter being set as an agent reads it: which, and its settings. */
function filteringFor(views: ReturnType<typeof useCanvasViews.getState>, path: string) {
  const pending = filteringOf(views, path)
  return pending && { filter: pending.filter, settings: pending.settings }
}

/**
 * What `image.get` answers, and every edit after its step. `read`: the stack of a picture not
 * open, when the caller has read its file already — the file and its `.ora`'s stack are read once.
 */
export async function report(path: string, read?: CanvasState) {
  const entry = canvasEntryOf(path)
  const state = entry?.state ?? read ?? (await readPictureStack(path))
  const views = useCanvasViews.getState()
  const tool = toolOf(views, path)
  const { armed, brush, selectionMode, sides, tolerance, contiguous, strength, paintsMask } = tool
  const selection = selectionOf(views, path)
  const { viewport, rulers, guides, snap, grid, maskAlone, exposure, toneMap } = canvasViewOf(
    views,
    path,
  )
  return {
    path,
    width: state.width,
    height: state.height,
    // Bottom first, the order they are drawn in and the order `index` counts in.
    layers: state.layers.map(layerReport),
    activeLayer: state.activeLayerId,
    // The layers picked in the Layers panel, the active one last.
    selectedLayerIds: picksOf(views, path, state),
    // The style or the adjustment picked under the active layer, which Details shows; null when
    // none is.
    selectedAdjustment: pickedAdjustmentId(views, path, state),
    selectedStyle: pickedStyleOf(views, path, state)?.kind ?? null,
    guides: state.guides,
    // Its vector paths, anchors and handles in picture pixels, and the one the pen and the path
    // operations act on.
    paths: state.paths,
    activePath: activeOf(views, path, 'paths', state),
    // Its slices, x, y, width and height in picture pixels, and the one the slice tool pulls.
    slices: state.slices,
    activeSlice: activeOf(views, path, 'slices', state),
    selection: selectionBounds(selection),
    // Whether the selection takes some pixels only partly (feathered, anti-aliased): a stroke, a
    // fill or a clear fades along its edge rather than stopping at it.
    softSelection: isSoftSelection(selection),
    open: entry !== null,
    unsaved: isCanvasDirty(useCanvases.getState(), path),
    undoSteps: entry?.history.past.length ?? 0,
    redoSteps: entry?.history.future.length ?? 0,
    tool: armed,
    selectionMode,
    // A polygon's corners or a star's points, as the shape tool draws them.
    sides,
    // What a click of the magic wand takes: how far a colour may stray, whether it must touch,
    // whether its edge is soft, whether it reads the picture as seen (the quick selection too).
    tolerance,
    contiguous,
    antiAlias: tool.antiAlias,
    sampleAll: tool.sampleAll,
    // What the gradient tool lays, and how far Image › Modify the selection reaches (pixels).
    gradient: { kind: tool.gradient, reverse: tool.reverse },
    modifyBy: tool.modifyBy,
    // How hard the blur and sharpen brushes work.
    strength,
    paintsMask,
    // The crop tool's frame, x, y, width and height in picture pixels; null when none is drawn.
    cropFrame: cropFrameOf(views, path),
    // The filter being set (image.showFilter), with every setting it reads; null when none is.
    filtering: filteringFor(views, path),
    brush: { ...brush, color: colourOf(brush.color) },
    zoom: viewport.scale,
    // A float picture's light shown through its exposure and tone map (image.setView).
    view: {
      rulers,
      guides,
      snap,
      grid,
      maskAlone,
      ...(holdsLight(state) ? { exposure, toneMap } : {}),
    },
    // Bytes, or half or full floats in linear light (a .hdr, a .exr), and the light the eyedropper
    // took last on one.
    depth: state.depth ?? 'bytes',
    ...(holdsLight(state) ? { pickedLight: pickedLightOf(views, path) } : {}),
  }
}
