import { z } from 'zod'
import { colourOf, packedColour } from '@shared/domain/color'
import { defined } from '@shared/guards'
import { EMBEDDED_FONTS } from '@shared/domain/font'
import { defineAction, type ActionDef } from '@/core/actions/registry'
import {
  isOpenShape,
  localShape,
  MAX_SIDES,
  MIN_SIDES,
  shapePaint,
} from '@/engines/canvas/shapeGeometry'
import { DEFAULT_BRUSH } from '@/engines/canvas/brush'
import { GRADIENT_KINDS } from '@/engines/canvas/gradient'
import { levelOf, movedBy } from '@/engines/canvas/layerSpace'
import {
  layerById,
  PARAGRAPH_BOX,
  SHAPE_KINDS,
  INTENSITY_RANGE,
  shapeLayer,
  TEXT_ALIGNS,
  TEXT_RANGE,
  TEXT_SIDES,
  WHITE,
  type LayerShape,
  type ShapeLayer,
  type TextLayer,
} from '@/engines/canvas/canvasState'
import {
  addLayer,
  clearGuides,
  setLayerShape,
  setLayerText,
  translateLayer,
} from '@/engines/canvas/commands'
import { cropKeeping, resizeCanvasKeeping } from '@/engines/canvas/commandsSurfaces'
import { cropRect } from '@/engines/canvas/crop'
import { TONE_MAPS, VIEW_EXPOSURE } from '@/engines/canvas/viewport'
import { newId } from '@/helpers/ids'
import { cropFrameOf, toolOf, useCanvasViews } from '@/stores/canvasViews'
import { noProject } from '@/stores/project'
import {
  brushWith,
  COLOUR,
  coloursOf,
  COORDINATE,
  editing,
  engineOf,
  LAYER_ID,
  layerOf,
  needActiveMask,
  needFloats,
  openPathOf,
  POINT,
  poured,
  report,
  SIDE,
  stackOf,
  together,
  withPath,
} from './actionSupport'
import { newCaption, shapeName } from './components/layerWords'
import { MAX_PICTURE_SIDE } from './imageFiles'
import { cleared, namesOf, nudgedSelection } from './layerRules'
import { movedSelection } from './selectionActions'

/**
 * What the drawing tools do, as agents drive them — the bucket, the eyedropper, the move tool's
 * nudge, the text and shape tools, the crop, the picture's size, and the view's switches. Each
 * edit is ONE undo step of the picture; the view and the eyedropper are not edits.
 */

const FONT_FAMILIES = EMBEDDED_FONTS.map(font => font.family)

const FONT = z
  .enum(FONT_FAMILIES)
  .optional()
  .describe(`The typeface, one the editor ships with: ${FONT_FAMILIES.join(', ')}`)

/** How far past its colours a caption's or a shape's light goes (`Intensity`). */
const INTENSITY = z
  .number()
  .min(INTENSITY_RANGE.min)
  .max(INTENSITY_RANGE.max)
  .optional()
  .describe(
    'On a float picture (.hdr, .exr): its colours’ light times 2^intensity, in stops — above 0, light past white, as a sun or a neon sign. Default 0, the colour as its swatch shows',
  )

/**
 * An intensity past 0 refused on a picture of bytes (`needFloats`): where a caption's or a shape's
 * enters, `textChanges` and `paintOf`.
 */
function needLight(path: string, intensity: number | undefined): void {
  if (intensity) needFloats(path, 'intensity')
}

/** How a caption is set, each value optional: what is left out is kept (or the default). */
export const TEXT_STYLE = z.object({
  font: FONT,
  size: z.number().min(1).max(MAX_PICTURE_SIDE).optional().describe('Body size in picture pixels'),
  color: COLOUR.optional(),
  intensity: INTENSITY,
  align: z.enum(TEXT_ALIGNS).optional(),
  lineHeight: z
    .number()
    .min(TEXT_RANGE.lineHeight.min)
    .max(TEXT_RANGE.lineHeight.max)
    .optional()
    .describe('A multiple of the size'),
  tracking: z
    .number()
    .min(TEXT_RANGE.tracking.min)
    .max(TEXT_RANGE.tracking.max)
    .optional()
    .describe('Thousandths of an em'),
})

const STROKE = z.object({ color: COLOUR, width: z.number().min(1).max(MAX_PICTURE_SIDE) })

/**
 * The fields of a caption of the picture `path` a call sets, in the layer's own terms: what every
 * call that sets one goes through, its intensity refused past 0 on a picture of bytes (`needLight`).
 */
export function textChanges(
  path: string,
  given: z.infer<typeof TEXT_STYLE> & { text?: string },
): Partial<
  Pick<
    TextLayer,
    'text' | 'font' | 'size' | 'color' | 'intensity' | 'align' | 'lineHeight' | 'tracking'
  >
> {
  needLight(path, given.intensity)
  const { font, color, ...rest } = given
  const packed = color === undefined ? null : packedColour(color)
  return defined({
    ...rest,
    font: font === undefined ? undefined : { source: 'embedded', family: font },
    color: packed ?? undefined,
  })
}

/**
 * What a shape may be painted with, one rule for the two actions that paint one: something drawn,
 * and no inside filled on a line or an arrow, which has none.
 */
function throwUnpainted(shape: LayerShape, paint: Pick<ShapeLayer, 'fill' | 'stroke'>): void {
  if (paint.fill === null && paint.stroke === null)
    throw new Error('A shape with neither fill nor stroke paints nothing: give it one')
  if (isOpenShape(shape) && paint.fill !== null)
    throw new Error(`A ${shape} has no inside to fill: set its stroke`)
}

/**
 * A shape's paint as a call gives it — a colour, none (null), or the layer's own (absent) — and how
 * far past white it shines, refused past 0 on a picture of bytes (`needLight`): where the two
 * actions that paint a shape of the picture `path` take its paint in.
 */
function paintOf(
  path: string,
  {
    fill,
    stroke,
    intensity,
  }: {
    fill?: string | null
    stroke?: { color: string; width: number } | null
    intensity?: number
  },
): Partial<Pick<ShapeLayer, 'fill' | 'stroke' | 'intensity'>> {
  needLight(path, intensity)
  const packed = (hex: string) => packedColour(hex) ?? 0
  return {
    ...(fill === undefined ? {} : { fill: fill === null ? null : packed(fill) }),
    ...(stroke === undefined
      ? {}
      : { stroke: stroke === null ? null : { color: packed(stroke.color), width: stroke.width } }),
    ...defined({ intensity }),
  }
}

/** One of the pair: the foreground is the brush's colour, the background the tab's other one. */
const setColor = (path: string, which: 'foreground' | 'background', color: number): void =>
  useCanvasViews.getState().setColor(path, which, color)

const colorsOf = (path: string) => {
  const { brush, background } = toolOf(useCanvasViews.getState(), path)
  return { path, foreground: colourOf(brush.color), background: colourOf(background) }
}

export const DRAW_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'image.fill',
    title: 'actions.image.fill',
    description:
      'Fills a layer of a picture (default the active one) with a colour — the selection only, when there is one, else the whole layer, as the paint bucket does — or clears it back to transparency with color transparent — to the tab’s background colour (image.setColors) where the layer has something, its transparency kept, when its transparency is locked. On the layer’s pixels — or, layerId left out, on its mask while the tab paints the mask (image.setTool mask): the colour’s grey there, and transparent makes it the background colour’s grey (white, which shows, by default). Default colour: the brush’s. One undo step, laid once a drag by hand under way in its tab has ended.',
    input: withPath({
      layerId: LAYER_ID,
      color: z.union([COLOUR, z.literal('transparent')]).optional(),
    }),
    risk: 'edit',
    unavailable: noProject,
    run: ({ path, layerId, color }) =>
      poured('fill', path, layerId, (host, chosen, aim) => {
        const ink = color === 'transparent' ? null : brushWith(chosen, { color }).color
        return host.fillLayer(aim.layerId, ink, aim.surface)
      }),
  }),
  defineAction({
    name: 'image.gradient',
    title: 'actions.image.gradient',
    description:
      'Lays a gradient over a layer of a picture (default the active one) — the selection only, when there is one (fading along a feathered edge), else the whole layer, as the gradient tool does: the foreground colour at from, the background colour at to (picture pixels), each held flat past its end, at opacity over what the layer holds. kind: linear (along the line), radial (in rings about from, the line its radius), angle (swept counterclockwise round from, starting along the line), reflected (mirrored either side of from), diamond (in squares about from, turned to the line, a corner at to); default the tab’s (image.setTool gradient; at first linear). reverse true swaps the two colours; default the tab’s. On the layer’s pixels — or, layerId left out, on its mask while the tab paints the mask (image.setTool mask), in the colours’ greys. Default colours: the tab’s foreground and background (image.setColors); default opacity: the brush’s. Refused where image.fill is. One undo step, laid once a drag by hand under way in its tab has ended.',
    input: withPath({
      layerId: LAYER_ID,
      from: POINT.describe('Where the foreground colour stands'),
      to: POINT.describe('Where the background colour stands'),
      foreground: COLOUR.optional().describe('Default: the tab’s foreground colour'),
      background: COLOUR.optional().describe('Default: the tab’s background colour'),
      opacity: z.number().min(0).max(1).optional().describe('0 to 1. Default: the brush’s'),
      kind: z.enum(GRADIENT_KINDS).optional().describe('Default: the tab’s gradient'),
      reverse: z
        .boolean()
        .optional()
        .describe('true: from the background colour to the foreground'),
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, layerId, from, to, foreground, background, opacity, kind, reverse }) => {
      if (from.x === to.x && from.y === to.y)
        throw new Error('from and to are the same point: a gradient needs two ends to run between')
      return poured('fill', path, layerId, (host, chosen, aim) => {
        const tab = toolOf(useCanvasViews.getState(), chosen)
        const pair = coloursOf(chosen, { foreground, background })
        const [first, second] =
          (reverse ?? tab.reverse)
            ? [pair.background, pair.foreground]
            : [pair.foreground, pair.background]
        const ink = { from: first, to: second, opacity: brushWith(chosen, { opacity }).opacity }
        const line = { from, to, kind: kind ?? tab.gradient }
        return host.gradientLayer(aim.layerId, line, ink, aim.surface)
      })
    },
  }),
  defineAction({
    name: 'image.pickColor',
    title: 'actions.image.pickColor',
    description:
      'Takes the colour of the active layer of a picture at a point (picture pixels) — the eyedropper — and makes it the foreground colour, or with into background the background colour (⌥ with the eyedropper). Returns it, or null where the layer is transparent (the colours are then kept). On a float picture (.hdr, .exr: depth half or float in image.get) also returns light, the red, green, blue and alpha it holds there in linear light, values past 1 kept — the colour being that light as a swatch shows it, in sRGB, cut at white; Details shows it too. Not an undo step.',
    input: withPath({
      x: COORDINATE,
      y: COORDINATE,
      into: z.enum(['foreground', 'background']).optional().describe('Default foreground'),
    }),
    risk: 'read',
    unavailable: noProject,
    run: async ({ path, x, y, into = 'foreground' }) => {
      const { host, at } = await engineOf(path)
      const chosen = at()
      const picked = host.pickAt({ x, y })
      if (picked === null) return { path: chosen, color: null }
      const { color, light } = picked
      setColor(chosen, into, color)
      useCanvasViews.getState().setPickedLight(chosen, light)
      return { path: chosen, color: colourOf(color), ...(light ? { light } : {}) }
    },
  }),
  defineAction({
    name: 'image.setColors',
    title: 'actions.image.setColors',
    description:
      'Sets the foreground colour (what the brush, the pencil, the shapes, the text and the bucket paint with) and the background colour (where a gradient ends, what the eraser and a clear lay on a mask or on a layer whose transparency is locked) of a picture’s tab — the pair at the foot of its tool column. What is left out is kept. Session state: not an undo step.',
    input: withPath({ foreground: COLOUR.optional(), background: COLOUR.optional() }),
    risk: 'read',
    unavailable: noProject,
    run: ({ path, foreground, background }) => {
      const chosen = openPathOf(path)
      const front = foreground === undefined ? null : packedColour(foreground)
      const back = background === undefined ? null : packedColour(background)
      if (front !== null) setColor(chosen, 'foreground', front)
      if (back !== null) setColor(chosen, 'background', back)
      return colorsOf(chosen)
    },
  }),
  defineAction({
    name: 'image.swapColors',
    title: 'actions.image.swapColors',
    description:
      'Swaps the foreground and background colours of a picture’s tab (X). Session state: not an undo step.',
    input: withPath({}),
    risk: 'read',
    unavailable: noProject,
    run: ({ path }) => {
      const chosen = openPathOf(path)
      const { brush, background } = toolOf(useCanvasViews.getState(), chosen)
      setColor(chosen, 'foreground', background)
      setColor(chosen, 'background', brush.color)
      return colorsOf(chosen)
    },
  }),
  defineAction({
    name: 'image.resetColors',
    title: 'actions.image.resetColors',
    description:
      'Puts the colours of a picture’s tab back to black on white: black foreground, white background (D). Session state: not an undo step.',
    input: withPath({}),
    risk: 'read',
    unavailable: noProject,
    run: ({ path }) => {
      const chosen = openPathOf(path)
      setColor(chosen, 'foreground', DEFAULT_BRUSH.color)
      setColor(chosen, 'background', WHITE)
      return colorsOf(chosen)
    },
  }),
  defineAction({
    name: 'image.nudge',
    title: 'actions.image.nudge',
    description:
      'Moves by dx, dy picture pixels what the arrows of a picture’s tab move (⇧ moves 10): the selection’s outline when a selection tool is armed and something is selected (as image.moveSelection, not an undo step), else the selected layers together (one undo step; refused, naming it, when one of them has its position locked).',
    input: withPath({ dx: COORDINATE, dy: COORDINATE }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, dx, dy }) => {
      const edit = await editing(path)
      const chosen = edit.at()
      const selection = nudgedSelection(chosen)
      if (selection) return movedSelection(chosen, selection, dx, dy)
      const { layers } = cleared('nudge', chosen, edit.stack())
      // Where they stand when the step is written, not before its await: two nudges in flight —
      // an arrow held, an agent's calls back to back — would both start from the same place.
      edit.step(
        state =>
          together(
            'layer:nudge',
            layers,
            layers.map(layer => {
              // Picture pixels, whatever the groups it hangs in do to a step of its own.
              const at = layerById(state, layer.id)?.transform ?? layer.transform
              const to = movedBy(levelOf(state, layer.id), at, { x: dx, y: dy })
              return translateLayer(layer.id, to.x, to.y)
            }),
          ),
        `${namesOf(layers)} did not move`,
      )
      return report(edit.at())
    },
  }),
  defineAction({
    name: 'image.addText',
    title: 'actions.image.addText',
    description:
      'Adds a text layer to a picture, above the active layer, its top-left corner at x, y (picture pixels): a single line that grows with its words, or with width and height a paragraph box its lines wrap in. Default colour: the brush’s; intensity, on a float picture only, makes it shine past white. One undo step. Returns its id.',
    input: withPath({
      text: z.string().min(1),
      x: COORDINATE,
      y: COORDINATE,
      width: SIDE.optional(),
      height: SIDE.optional(),
      name: z.string().min(1).optional().describe('Default « Text »'),
      ...TEXT_STYLE.shape,
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, text, x, y, width, height, name, ...style }) => {
      const edit = await editing(path)
      const id = newId()
      const box = width !== undefined && height !== undefined ? { width, height } : null
      const color = brushWith(edit.at(), { color: style.color }).color
      const layer: TextLayer = {
        ...newCaption(id, text, { x, y }, box, color),
        ...textChanges(edit.at(), { ...style, color: undefined }),
        ...defined({ name }),
      }
      edit.step(() => addLayer(layer), 'The text could not be added')
      return { layerId: id, ...(await report(edit.at())) }
    },
  }),
  defineAction({
    name: 'image.setText',
    title: 'actions.image.setText',
    description:
      'Sets a text layer of a picture (default the active one): its words, typeface, size, colour, intensity (a float picture’s light past white), alignment, line height, tracking, and its box — width and height for a paragraph, point true to make it a single line again; for a caption on a path (image.addTextOnPath), where its first letter stands along it (offset, in pixels) and on which side (side). What is left out is kept. One undo step.',
    input: withPath({
      layerId: LAYER_ID,
      text: z.string().optional(),
      width: SIDE.optional(),
      height: SIDE.optional(),
      point: z.boolean().optional().describe('true: no box, a single line'),
      offset: z
        .number()
        .min(0)
        .max(1_000_000)
        .optional()
        .describe('A caption on a path: how far along it its first letter stands, in pixels'),
      side: z
        .enum(TEXT_SIDES)
        .optional()
        .describe('A caption on a path: above, reading the way it runs, or below, flipped'),
      ...TEXT_STYLE.shape,
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, layerId, width, height, point, offset, side, ...given }) => {
      const edit = await editing(path)
      const chosen = edit.at()
      const layer = layerOf(chosen, layerId)
      if (layer.kind !== 'text') throw new Error(`${layer.name} is not a text layer`)
      const placed = defined({ offset, side })
      if (Object.keys(placed).length > 0 && !layer.along)
        throw new Error(
          `${layer.name} does not run along a path: offset and side are for one that does`,
        )
      const along =
        layer.along && Object.keys(placed).length > 0
          ? { along: { ...layer.along, ...placed } }
          : {}
      const sized =
        point === true
          ? { box: null }
          : width !== undefined || height !== undefined
            ? {
                box: {
                  width: width ?? layer.box?.width ?? PARAGRAPH_BOX.width,
                  height: height ?? layer.box?.height ?? PARAGRAPH_BOX.height,
                },
              }
            : {}
      const changes = { ...textChanges(chosen, given), ...sized, ...along }
      if (Object.keys(changes).length === 0) return report(edit.at())
      edit.step(() => setLayerText(layer.id, changes), `${layer.name} did not change`)
      return report(edit.at())
    },
  }),
  defineAction({
    name: 'image.addShape',
    title: 'actions.image.addShape',
    description: `Adds a shape layer to a picture, above the active layer — ${SHAPE_KINDS.join(', ')} — drawn from one point to another in picture pixels (two opposite corners of a rectangle's or an ellipse's box, the two ends of a line or an arrow, the centre then one point of a polygon or a star), with sides for a polygon or a star. Its paint: fill (a colour or null) and stroke ({ color, width } or null); default, a closed shape filled and a line stroked with the brush’s colour; intensity, on a float picture only, makes them shine past white. It stays editable (image.setShape). One undo step. Returns its id.`,
    input: withPath({
      shape: z.enum(SHAPE_KINDS),
      from: POINT,
      to: POINT,
      sides: z.number().int().min(MIN_SIDES).max(MAX_SIDES).optional(),
      fill: COLOUR.nullable().optional(),
      stroke: STROKE.nullable().optional(),
      intensity: INTENSITY,
      name: z.string().min(1).optional(),
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, shape, from, to, sides, fill, stroke, intensity, name }) => {
      const edit = await editing(path)
      const chosen = edit.at()
      const held = toolOf(useCanvasViews.getState(), chosen)
      const corners = sides ?? held.sides
      const { intensity: light, ...given } = paintOf(chosen, { fill, stroke, intensity })
      const paint = { ...shapePaint(shape, held.brush.color, held.brush.size), ...given }
      throwUnpainted(shape, paint)
      const local = localShape(shape, from, to, corners, paint.stroke?.width ?? 0)
      const id = newId()
      const layer = {
        ...shapeLayer(id, name ?? shapeName(shape), local.at, {
          shape,
          from: local.from,
          to: local.to,
          sides: corners,
          ...paint,
        }),
        ...defined({ intensity: light }),
      }
      edit.step(() => addLayer(layer), 'The shape could not be added')
      return { layerId: id, ...(await report(edit.at())) }
    },
  }),
  defineAction({
    name: 'image.setShape',
    title: 'actions.image.setShape',
    description:
      'Sets the paint of a shape layer of a picture (default the active one): fill (a colour, or null for none — lines and arrows have none), stroke ({ color, width }, or null), sides of a polygon or a star, intensity (a float picture’s light past white). A shape keeps a fill or a stroke. One undo step.',
    input: withPath({
      layerId: LAYER_ID,
      fill: COLOUR.nullable().optional(),
      stroke: STROKE.nullable().optional(),
      sides: z.number().int().min(MIN_SIDES).max(MAX_SIDES).optional(),
      intensity: INTENSITY,
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, layerId, fill, stroke, sides, intensity }) => {
      const edit = await editing(path)
      const chosen = edit.at()
      const layer = layerOf(chosen, layerId)
      if (layer.kind !== 'shape') throw new Error(`${layer.name} is not a shape layer`)
      const changes = { ...paintOf(chosen, { fill, stroke, intensity }), ...defined({ sides }) }
      throwUnpainted(layer.shape, { fill: layer.fill, stroke: layer.stroke, ...changes })
      if (Object.keys(changes).length === 0) return report(edit.at())
      edit.step(() => setLayerShape(layer.id, changes), `${layer.name} did not change`)
      return report(edit.at())
    },
  }),
  defineAction({
    name: 'image.crop',
    title: 'actions.image.crop',
    description:
      'Crops a picture to a rectangle (x, y, width, height in picture pixels, held inside the picture), or without one to the frame drawn with the crop tool (⏎; image.get cropFrame), which goes. ⌘Z gives back the pixels cut away. One undo step.',
    input: withPath({
      x: COORDINATE.optional(),
      y: COORDINATE.optional(),
      width: SIDE.optional(),
      height: SIDE.optional(),
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, x, y, width, height }) => {
      const edit = await editing(path)
      const chosen = edit.at()
      const state = edit.stack()
      const framing =
        x === undefined || y === undefined || width === undefined || height === undefined
      if (framing) cleared('crop', chosen, state)
      const asked = framing
        ? cropFrameOf(useCanvasViews.getState(), chosen)
        : { x, y, width, height }
      // In whole pixels inside the picture, as the crop tool's frame is: a crop never grows it.
      const rect =
        asked &&
        cropRect(asked, { x: asked.x + asked.width, y: asked.y + asked.height }, state, false)
      if (!rect)
        throw new Error(`That rectangle is outside ${chosen} (${state.width} × ${state.height})`)
      edit.step(() => cropKeeping(rect, edit.port), `${chosen} is already that size`)
      // The frame is spent; the engine drops it too, and says so a frame later.
      useCanvasViews.getState().setCropFrame(edit.at(), null)
      return report(edit.at())
    },
  }),
  defineAction({
    name: 'image.cancelCrop',
    title: 'actions.image.cancelCrop',
    description:
      'Takes the crop frame off a picture without cropping anything (Esc with the crop tool); refused when none is drawn. Not an undo step.',
    input: withPath({}),
    risk: 'read',
    unavailable: noProject,
    run: ({ path }) => {
      const chosen = openPathOf(path)
      cleared('cancelCrop', chosen, stackOf(chosen))
      useCanvasViews.getState().setCropFrame(chosen, null)
      return report(chosen)
    },
  }),
  defineAction({
    name: 'image.resizeCanvas',
    title: 'actions.image.resizeCanvas',
    description: `Changes the size of a picture’s frame (width, height in pixels, up to ${MAX_PICTURE_SIDE}) without scaling anything: the picture keeps its top-left corner, a larger frame adds transparent room on the right and at the bottom, a smaller one cuts there. ⌘Z gives back what was cut. One undo step.`,
    input: withPath({ width: SIDE.int(), height: SIDE.int() }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, width, height }) => {
      const edit = await editing(path)
      const chosen = edit.at()
      edit.step(
        () => resizeCanvasKeeping(width, height, edit.port),
        `${chosen} is already ${width} × ${height}`,
      )
      return report(edit.at())
    },
  }),
  defineAction({
    name: 'image.clearGuides',
    title: 'actions.image.clearGuides',
    description: 'Removes every guide of a picture. One undo step.',
    input: withPath({}),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path }) => {
      const edit = await editing(path)
      cleared('clearGuides', edit.at(), edit.stack())
      edit.step(() => clearGuides(), 'The guides could not be removed')
      return report(edit.at())
    },
  }),
  defineAction({
    name: 'image.setView',
    title: 'actions.image.setView',
    description: `Switches what a picture’s tab shows over it: the rulers (guides are pulled from them), the guides, snapping to the guides and the picture’s edges and centre, the pixel grid (seen once zoomed in far enough), and maskAlone, the active layer’s mask alone in greys in place of the picture. On a float picture (.hdr, .exr), how its light past 1 is shown: exposure in stops (${VIEW_EXPOSURE.min} to ${VIEW_EXPOSURE.max}; each stop doubles the light shown) and toneMap — clip (each value as it is, white past 1), reinhard (a soft roll-off, x / (1 + x)), aces (a film’s curve) — the screen alone: no pixel changes and a save writes the light as it is (an Exposure adjustment changes it). Session state: not an undo step, not saved.`,
    input: withPath({
      rulers: z.boolean().optional(),
      guides: z.boolean().optional(),
      snap: z.boolean().optional(),
      grid: z.boolean().optional(),
      maskAlone: z.boolean().optional(),
      exposure: z.number().min(VIEW_EXPOSURE.min).max(VIEW_EXPOSURE.max).optional(),
      toneMap: z.enum(TONE_MAPS).optional(),
    }),
    risk: 'read',
    unavailable: noProject,
    run: ({ path, rulers, guides, snap, grid, maskAlone, exposure, toneMap }) => {
      const chosen = openPathOf(path)
      if (maskAlone === true) needActiveMask(chosen)
      if (exposure !== undefined || toneMap !== undefined) needFloats(chosen, 'exposure or toneMap')
      // What is left out is kept: the store writes the defined fields only.
      useCanvasViews
        .getState()
        .setView(chosen, { rulers, guides, snap, grid, maskAlone, exposure, toneMap })
      return report(chosen)
    },
  }),
]
