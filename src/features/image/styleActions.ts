import { z } from 'zod'
import { BLEND_MODES } from '@shared/domain/canvasBlend'
import { packedColour } from '@shared/domain/color'
import { defined } from '@shared/guards'
import { defineAction, type ActionDef } from '@/core/actions/registry'
import { setLayerStyles } from '@/engines/canvas/commands'
import {
  GLOW_SOURCES,
  STROKE_POSITIONS,
  STYLE_FIELDS,
  STYLE_KINDS,
  STYLE_RANGE,
  styleRange,
  styleWith,
  stylesWithout,
} from '@/engines/canvas/layerStyles'
import { noProject } from '@/stores/project'
import { COLOUR, editing, LAYER_ID, layerOf, report, strayFields, withPath } from './actionSupport'
import { styleRefusal, throwRefusal, unstyleRefusal } from './layerRules'

/**
 * Layer styles as agents drive them: what Details › Styles shows, field for field — Photoshop's
 * drop shadow, inner shadow, outer glow, inner glow, stroke and colour overlay, drawn around and
 * over a layer's pixels without touching them. One undo step; a slider dragged in the panel
 * merges its steps.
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
    .describe('colorOverlay: how its colour mixes with the layer’s pixels. Default normal'),
})

const KIND = z.enum(STYLE_KINDS)

/** What each kind reads, said once for the description. */
const READS = STYLE_KINDS.map(kind => `${kind} (${STYLE_FIELDS[kind].join(', ')})`).join(', ')

export const STYLE_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'image.setLayerStyle',
    title: 'actions.image.setLayerStyle',
    description: `Adds a layer style to a layer of a picture (default the active one) — a pixel, text or shape layer — or sets the one it has: ${READS}. A style missing is added with Photoshop’s defaults and switched on, then given what the call names; one held keeps what is left out. A field another kind reads is refused. Drawn in Photoshop’s order — drop shadow and outer glow under the layer, its pixels at its fill opacity, then colour overlay, inner glow, inner shadow and stroke — from the layer’s pixels and its mask, live, never into them: the layer’s blend and opacity take the whole, its fill opacity its pixels alone. image.get reports each layer’s styles. One undo step.`,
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
      throwRefusal(styleRefusal(layer), layer)
      const reads = STYLE_FIELDS[style]
      const stray = strayFields(given, [...reads, 'enabled'])
      if (stray.length > 0)
        throw new Error(
          `A ${style} reads ${reads.join(', ')}, not ${stray.join(', ')}: ${layer.name} was left as it was`,
        )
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
      const styles = styleWith(layer.styles, style, fields)
      edit.step(
        () => setLayerStyles(layer.id, styles, style, fields),
        `${layer.name}’s ${style} could not be set`,
      )
      return report(edit.at())
    },
  }),
  defineAction({
    name: 'image.removeLayerStyle',
    title: 'actions.image.removeLayerStyle',
    description:
      'Removes a layer style from a layer of a picture (default the active one), its settings with it — or, style left out, every style of the layer. To keep a style without drawing it, image.setLayerStyle with enabled false. One undo step.',
    input: withPath({
      layerId: LAYER_ID,
      style: KIND.optional().describe('The style removed. Left out: every style of the layer'),
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, layerId, style }) => {
      const edit = await editing(path)
      const layer = layerOf(edit.at(), layerId)
      throwRefusal(unstyleRefusal(layer, style), layer)
      const styles = style ? stylesWithout(layer.styles, style) : undefined
      edit.step(
        () => setLayerStyles(layer.id, styles, style ?? 'all', { removed: true }),
        `${layer.name}’s styles could not be removed`,
      )
      return report(edit.at())
    },
  }),
]
