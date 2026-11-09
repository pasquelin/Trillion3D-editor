import { z } from 'zod'
import { BLEND_MODES, type BlendMode } from '@shared/domain/canvasBlend'
import { packedColour } from '@shared/domain/color'
import { defined } from '@shared/guards'
import { defineAction, RefusalForPerson, type ActionDef } from '@/core/actions/registry'
import type { Layer, LayerStyleKind } from '@/engines/canvas/canvasState'
import { setLayerStyles } from '@/engines/canvas/commands'
import { FLOAT_BLENDS, styleCuttingIn } from '@/engines/canvas/floatRules'
import {
  GLOW_SOURCES,
  heldStyles,
  STROKE_POSITIONS,
  STYLE_FIELDS,
  STYLE_KINDS,
  STYLE_RANGE,
  styleRange,
  styleWith,
  stylesWithout,
} from '@/engines/canvas/layerStyles'
import { strayFields } from '@/helpers/objects'
import { pickedStyleOf, useCanvasViews } from '@/stores/canvasViews'
import { noProject } from '@/stores/project'
import {
  COLOUR,
  editing,
  engineOf,
  LAYER_ID,
  layerOf,
  pickPart,
  report,
  stackOf,
  withPath,
} from './actionSupport'
import { refusalWords, styleRefusal, throwRefusal, unstyleRefusal } from './layerRules'

/**
 * Layer styles as agents drive them: what Details shows of the style picked under its layer in the
 * Layers panel, field for field — Photoshop's drop shadow, inner shadow, outer glow, inner glow,
 * stroke and colour overlay, drawn around and over a layer's pixels without touching them. One
 * undo step; a slider dragged in the panel merges its steps.
 */

const ranged = (range: { min: number; max: number }, what: string) =>
  z.number().min(range.min).max(range.max).optional().describe(what)

/** Every setting a style may be given; each kind reads its own (`STYLE_FIELDS`). */
const SETTINGS = z.object({
  enabled: z
    .boolean()
    .optional()
    .describe('false keeps the style and its settings without drawing it; a style added is on'),
  color: COLOUR.optional().describe(
    '#rrggbb. Defaults: shadows and stroke #000000, glows #ffffbe, colorOverlay #ff0000',
  ),
  opacity: ranged(
    STYLE_RANGE.opacity,
    '0 to 1, how much the effect covers. Defaults: shadows and glows 0.75, stroke and colorOverlay 1',
  ),
  angle: ranged(
    STYLE_RANGE.angle,
    'dropShadow, innerShadow: degrees, -180 to 180, where the light comes from — 0 the right, 90 above, the shadow falling the other way. Default 120 (from the top left)',
  ),
  distance: ranged(
    STYLE_RANGE.distance,
    'dropShadow, innerShadow: picture pixels the shadow is cast by, 0 to 1000. Default 5',
  ),
  spread: ranged(
    STYLE_RANGE.spread,
    'dropShadow, outerGlow (spread), innerShadow, innerGlow (choke): 0 to 1, the share of size grown hard before the rest is blurred — 1 is a hard edge. Default 0',
  ),
  size: ranged(
    STYLE_RANGE.size,
    `shadows and glows: 0 to ${STYLE_RANGE.size.max} picture pixels, how far the effect reaches and softens, default 5; stroke: its width, ${STYLE_RANGE.strokeSize.min} to ${STYLE_RANGE.strokeSize.max}, default 3`,
  ),
  position: z
    .enum(STROKE_POSITIONS)
    .optional()
    .describe('stroke: outside the layer’s edge, inside it, or center astride it. Default outside'),
  source: z
    .enum(GLOW_SOURCES)
    .optional()
    .describe(
      'innerGlow: edge, glowing in from the edge, or center, out from the middle. Default edge',
    ),
  blend: z
    .enum(BLEND_MODES)
    .optional()
    .describe(
      `colorOverlay: how its colour mixes with the layer’s pixels. Default normal. On a float picture (.hdr, .exr), only ${FLOAT_BLENDS.join(', ')} are brought in — given, or switched on with the style; one the style held already stays through other edits`,
    ),
})

const KIND = z.enum(STYLE_KINDS)

/** What each kind reads, said once for the description. */
const READS = STYLE_KINDS.map(kind => `${kind} (${STYLE_FIELDS[kind].join(', ')})`).join(', ')

/**
 * The style of `layer` a removal means when none is named: the one picked under it in the Layers
 * panel, else its only one — refused with the ones it wears when that leaves none.
 */
function styleMeant(path: string, layer: Layer): LayerStyleKind {
  const picked = pickedStyleOf(useCanvasViews.getState(), path, stackOf(path))
  if (picked?.layer.id === layer.id) return picked.kind
  const worn = heldStyles(layer.styles).map(([kind]) => kind)
  const [only] = worn
  if (only && worn.length === 1) return only
  throw new Error(
    `${layer.name} wears several styles: name one with style, or remove them all with all: true — ${worn.join(', ')}`,
  )
}

/**
 * A style refused for the blend it would bring into a float picture: named, with what to do — its
 * mode changed, or the style removed.
 */
const cutRefusal = (layer: Layer, kind: LayerStyleKind, blend?: BlendMode): RefusalForPerson =>
  new RefusalForPerson(
    `${layer.name}’s ${kind} would blend in ${blend}, which reads tones between 0 and 1 and would cut the light past 1 of a float picture (.hdr, .exr): give it ${FLOAT_BLENDS.join(', ')} (blend), or remove it (image.removeLayerStyle) — ${layer.name} was left as it was`,
    [refusalWords('floatBlend')],
  )

export const STYLE_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'image.setLayerStyle',
    title: 'actions.image.setLayerStyle',
    description: `Adds a layer style to a layer of a picture (default the active one) — a pixel, text or shape layer — or sets the one it has: ${READS}. A style missing is added with Photoshop’s defaults and switched on, then given what the call names; it becomes the one selected, a row under its layer in the Layers panel, Details showing its settings. One held keeps what is left out. A field another kind reads is refused. Drawn in Photoshop’s order — drop shadow and outer glow under the layer, its pixels graded by its adjustments at its fill opacity, then colour overlay, inner glow, inner shadow and stroke — from the layer’s graded pixels and its mask, live, never into them: the layer’s blend and opacity take the whole, its fill opacity its pixels alone. image.get reports each layer’s styles. One undo step.`,
    input: withPath({
      layerId: LAYER_ID,
      style: KIND.describe('Which style'),
      ...SETTINGS.shape,
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, layerId, style, ...given }) => {
      const edit = await editing(path)
      const layer = layerOf(edit.at(), layerId)
      const reads = STYLE_FIELDS[style]
      const stray = strayFields(given, [...reads, 'enabled'])
      if (stray.length > 0)
        throw new Error(
          `A ${style} reads ${reads.join(', ')}, not ${stray.join(', ')}: ${layer.name} was left as it was`,
        )
      throwRefusal(styleRefusal(layer), layer)
      // The schema holds every kind's sizes; a stroke of no width would draw nothing.
      const sized = styleRange(style, 'size')
      if (given.size !== undefined && given.size < sized.min)
        throw new Error(
          `A ${style}'s size is ${sized.min} to ${sized.max}, not ${given.size}: ${layer.name} was left as it was`,
        )
      const { color, ...rest } = given
      const fields = defined({
        ...rest,
        color: color === undefined ? undefined : (packedColour(color) ?? undefined),
      })
      const added = !layer.styles?.[style]
      const styles = styleWith(layer.styles, style, fields)
      // The style's own blend held to what the picture takes, as the command holds it.
      const cut = edit.stack().depth ? styleCuttingIn(layer.styles, styles) : null
      if (cut) throw cutRefusal(layer, cut, styles?.[cut]?.blend)
      edit.step(
        () => setLayerStyles(layer.id, styles, style, fields),
        `${layer.name}’s ${style} could not be set`,
      )
      if (added) pickPart(edit.at(), layer.id, { kind: 'style', id: style })
      return report(edit.at())
    },
  }),
  defineAction({
    name: 'image.removeLayerStyle',
    title: 'actions.image.removeLayerStyle',
    description:
      'Removes a layer style from a layer of a picture (default the active one), its settings with it: the one named — style left out, the one selected under it in the Layers panel, else its only one, what the Delete key and the panel’s delete button do while one is selected — or, all true, every style of the layer. To keep a style without drawing it, image.setLayerStyle with enabled false. One undo step.',
    input: withPath({
      layerId: LAYER_ID,
      style: KIND.optional().describe(
        'The style removed. Left out: the one selected in the Layers panel, else the layer’s only one',
      ),
      all: z
        .boolean()
        .optional()
        .describe('true removes every style of the layer; style is then left out'),
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, layerId, style, all }) => {
      const edit = await editing(path)
      const layer = layerOf(edit.at(), layerId)
      if (all && style)
        throw new Error('Name a style, or remove them all with all: true — not both')
      throwRefusal(unstyleRefusal(layer, style), layer)
      const kind = all ? 'all' : (style ?? styleMeant(edit.at(), layer))
      const styles = kind === 'all' ? undefined : stylesWithout(layer.styles, kind)
      // Picked, it is let go with it, and Details goes back to the layer (`letGoOfStalePicks`).
      edit.step(
        () => setLayerStyles(layer.id, styles, kind, { removed: true }),
        `${layer.name}’s styles could not be removed`,
      )
      return report(edit.at())
    },
  }),
  defineAction({
    name: 'image.selectLayerStyle',
    title: 'actions.image.selectLayerStyle',
    description:
      'Selects a layer style of a layer of a picture, as a click on its row under the layer in the Layers panel does: its layer becomes the active one, alone, and Details shows the style’s settings; the Delete key and the panel’s delete button then remove it. image.selectLayers selects the layer itself again. image.get says which is selected (selectedStyle). Not an undo step.',
    input: withPath({
      layerId: LAYER_ID,
      style: KIND.describe(
        'Which style: one the layer wears (image.get lists each layer’s styles)',
      ),
    }),
    risk: 'read',
    unavailable: noProject,
    run: async ({ path, layerId, style }) => {
      const chosen = (await engineOf(path)).at()
      const layer = layerOf(chosen, layerId)
      throwRefusal(unstyleRefusal(layer, style), layer)
      pickPart(chosen, layer.id, { kind: 'style', id: style })
      return report(chosen)
    },
  }),
]
