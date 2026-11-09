import { z } from 'zod'
import { defined } from '@shared/guards'
import { defineAction, type ActionDef } from '@/core/actions/registry'
import { NOISE_DISTRIBUTIONS, OFFSET_EDGES, PICTURE_FILTERS } from '@/engines/canvas/pictureFilter'
import { openDocument } from '@/features/shell/documents'
import { panelsStore } from '@/features/shell/panels'
import { filteringOf, useCanvasViews } from '@/stores/canvasViews'
import { noProject } from '@/stores/project'
import {
  COLOUR,
  coloursOf,
  engineOf,
  handsOff,
  LAYER_ID,
  openPathOf,
  poured,
  report,
  stackOf,
  withPath,
  type ColourNames,
} from './actionSupport'
import { rememberFilter, useFilterMemory, type AppliedFilter } from './filterMemory'
import { startFilter } from './filterSession'
import {
  FILTER_SETTINGS,
  filterSettingsOf,
  pictureFilterOf,
  SETTABLE_FILTERS,
  settingBounds,
  settingReaders,
  settingsRefusal,
  type FilterSettings,
  type NumberSetting,
  type ToggleSetting,
} from './filterSettings'
import { cleared, filterOperation, refusalError, type PictureOperationId } from './layerRules'
import { FLOAT_FILTERS } from '@/engines/canvas/floatRules'

/**
 * The Filter menu as agents drive it: a filter applied to a layer, the last one applied again, and
 * a filter set as a person sets it — its settings in Details, its result live on the canvas — then
 * applied or let go. Each filter applied is one undo step of the picture.
 */

/** A setting that is a number, bounded as the widest filter that reads it, saying who reads it. */
function numberSetting(name: NumberSetting, what: string) {
  const { min, max } = settingBounds(name)
  return z
    .number()
    .min(min)
    .max(max)
    .optional()
    .describe(`${what}. ${settingReaders(name)}`)
}

const toggleSetting = (name: ToggleSetting, what: string) =>
  z
    .boolean()
    .optional()
    .describe(`${what}. ${settingReaders(name)}`)

/** Every setting a filter may read, each named once whatever filter reads it. */
const SETTINGS = {
  radius: numberSetting(
    'radius',
    'Picture pixels: the deviation of the blur (gaussianBlur, unsharpMask, highPass), how far the box reaches on each side of a pixel (boxBlur), the neighbourhood whose median each pixel takes (median)',
  ),
  amount: numberSetting(
    'amount',
    'Per cent: how much of the detail is added back (unsharpMask), the largest change of a pixel — twice the deviation of the gaussian kind (addNoise), how deep the relief is (emboss)',
  ),
  threshold: numberSetting(
    'threshold',
    'unsharpMask: how many levels of 255 a pixel must differ from its surroundings by to be sharpened; 0 sharpens every pixel',
  ),
  angle: numberSetting(
    'angle',
    'Degrees counter-clockwise from the right: the direction of the streaks (motionBlur), where the light comes from (emboss)',
  ),
  distance: numberSetting('distance', 'motionBlur: how long the streaks are, picture pixels'),
  cell: numberSetting('cell', 'mosaic: the side of each square, picture pixels'),
  height: numberSetting(
    'height',
    'emboss: how far apart, in picture pixels, the two pixels whose difference makes the relief',
  ),
  horizontal: numberSetting(
    'horizontal',
    'offset: picture pixels the layer moves right (negative: left); half the picture’s width brings the side seams of a tiling texture to the middle',
  ),
  vertical: numberSetting(
    'vertical',
    'offset: picture pixels the layer moves down (negative: up); half the picture’s height brings the top and bottom seams to the middle',
  ),
  edges: z
    .enum(OFFSET_EDGES)
    .optional()
    .describe(
      `offset: what comes in at the edges it uncovers — wrap (what left by the other side: the tiling way), repeat (the edge pixels stretched), transparent. ${settingReaders('edges')}`,
    ),
  distribution: z
    .enum(NOISE_DISTRIBUTIONS)
    .optional()
    .describe(
      `addNoise: uniform (changes evenly spread up to amount) or gaussian (a bell: most pixels change a little, a few a lot). ${settingReaders('distribution')}`,
    ),
  monochromatic: toggleSetting(
    'monochromatic',
    'addNoise: the same change on red, green and blue — grey grain, no coloured specks',
  ),
  seed: numberSetting(
    'seed',
    'addNoise, clouds: which random pattern; the same seed lays the same pixels again',
  ),
  strength: numberSetting(
    'strength',
    'normalMap: how steep the relief is — how many picture pixels white stands above black',
  ),
  blur: numberSetting(
    'blur',
    'normalMap: picture pixels the height is softened by first — fewer, smoother bumps; 0 keeps every detail',
  ),
  invert: toggleSetting('invert', 'normalMap: dark is high, rather than light'),
  wrap: toggleSetting(
    'wrap',
    'normalMap: reads across the edges as if the picture repeated — no seam on a tiling texture',
  ),
}

const FILTER = z
  .enum(PICTURE_FILTERS)
  .optional()
  .describe(
    `The filter, and the settings it reads: ${PICTURE_FILTERS.map(filter => `${filter} (${FILTER_SETTINGS[filter].map(spec => spec.name).join(', ') || 'none'})`).join(', ')}. Left out: the filter being set on the picture (image.showFilter), applied as it is set — no layerId, setting or colour beside it`,
  )

/**
 * A filter applied by call, refused as `operation` is: its settings filled with the filter's
 * defaults for this picture, laid once the hand lets go of the tab, then remembered — the next one
 * set opens on them, and Last filter applies them again.
 */
function applied(
  operation: PictureOperationId,
  path: string | undefined,
  layerId: string | undefined,
  { filter, settings: given }: AppliedFilter,
  colours: ColourNames,
) {
  return poured(operation, path, layerId, (host, chosen, aim) => {
    const settings = filterSettingsOf(filter, given, stackOf(chosen))
    const run = pictureFilterOf(filter, settings, coloursOf(chosen, colours))
    const refused = host.filterLayer(aim.layerId, run, aim.surface)
    if (!refused) rememberFilter({ filter, settings })
    return refused
  })
}

/**
 * The filter being set on the picture at `path`, applied as it is set — on the active layer and the
 * surface it was set on, which nothing can have moved without letting it go — and ended.
 */
function appliedPending(path: string | undefined, beside: object) {
  const chosen = openPathOf(path)
  const views = useCanvasViews.getState()
  const pending = filteringOf(views, chosen)
  if (!pending) throw refusalError('noFilterSet', null)
  if (Object.values(beside).some(value => value !== undefined))
    throw new Error(
      `The filter being set (${pending.filter}) is applied as it is set: change its settings with image.setFilter, and leave the layer and the colours out`,
    )
  views.setFiltering(chosen, null)
  return applied(filterOperation(pending.filter), chosen, undefined, pending, {})
}

/** Settings checked against the filter that reads them, in an agent's words. */
function checked(filter: AppliedFilter['filter'], given: FilterSettings): FilterSettings {
  const wrong = settingsRefusal(filter, given)
  if (wrong) throw new Error(wrong)
  return given
}

export const FILTER_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'image.applyFilter',
    title: 'actions.image.applyFilter',
    description: `Runs a filter of the Filter menu over a layer of a picture (default the active one) — the selection only, when there is one, else the whole layer — its result replacing what was there: gaussianBlur, motionBlur and boxBlur blur (the edge pixels repeated past the edges); unsharpMask and sharpen bring out detail; addNoise adds grain; median takes specks and noise out and keeps edges; mosaic lays squares of their average colour; emboss makes a grey relief lit from angle; findEdges draws dark lines where the colour changes, over white; highPass keeps the detail alone over middle grey (a layer for Overlay); offset moves the pixels, wrapping round by default — half the picture (its default) brings a tiling texture’s seams to the middle; clouds lays a tiling noise between the foreground and background colours over the layer’s pixels; normalMap reads the layer’s grey as height and writes a tangent-space normal map (green up, flat #8080ff). Each setting is read by the filters its description names and refused by the others; left out, it takes its default. On the layer’s pixels — or, layerId left out, on its mask while the tab paints the mask (image.setTool mask), in greys, where normalMap is refused; on a layer whose transparency is locked, every pixel keeps its alpha. Refused where painting is: locked pixels, a text, shape, group or adjustment layer. On a float picture’s pixels (.hdr, .exr: light past 1) only ${FLOAT_FILTERS.join(', ')}, which keep that light — the others read tones between 0 and 1 and are refused. Without filter, applies the filter being set on the picture (image.showFilter; ⏎ or ✓ in its tab) as it is set, and ends it. One undo step, laid once a drag by hand under way in its tab has ended; image.repeatFilter applies it again.`,
    input: withPath({
      layerId: LAYER_ID,
      filter: FILTER,
      ...SETTINGS,
      foreground: COLOUR.optional().describe(
        'clouds: the colour of the darkest of it. Default: the tab’s foreground (image.setColors)',
      ),
      background: COLOUR.optional().describe(
        'clouds: the colour of the lightest of it. Default: the tab’s background',
      ),
    }),
    risk: 'edit',
    unavailable: noProject,
    run: ({ path, layerId, filter, foreground, background, ...given }) => {
      if (filter === undefined)
        return appliedPending(path, { layerId, foreground, background, ...given })
      if (filter !== 'clouds' && (foreground !== undefined || background !== undefined))
        throw new Error(`${filter} reads no colour: foreground and background are clouds’`)
      return applied(
        filterOperation(filter),
        path,
        layerId,
        { filter, settings: checked(filter, given) },
        { foreground, background },
      )
    },
  }),
  defineAction({
    name: 'image.repeatFilter',
    title: 'actions.image.repeatFilter',
    description:
      'Applies the last filter again, with the settings it was applied with — by anyone, on any picture — to a layer of a picture (default the active one), as Filter › Last filter (⌃⌥F on a Mac, Ctrl+Alt+F elsewhere) does; clouds takes the tab’s colours of now. Landing and refused as image.applyFilter is; refused when no filter has been applied yet. One undo step.',
    input: withPath({ layerId: LAYER_ID }),
    risk: 'edit',
    unavailable: noProject,
    run: ({ path, layerId }) => {
      const last = useFilterMemory.getState().last
      if (!last) throw refusalError('noLastFilter', null)
      return applied('repeatFilter', path, layerId, last, {})
    },
  }),
  defineAction({
    name: 'image.showFilter',
    title: 'actions.image.showFilter',
    description: `Starts setting a filter of the Filter menu on a picture, as its row does for a person, its tab brought to the front: the filter’s settings — as it was last applied — in Details, and its result shown live on the active layer (its mask while the tab paints the mask), cut to the selection, nothing written. image.setFilter changes the settings; image.applyFilter without filter applies it (⏎, or ✓ in the options bar: one undo step); image.cancelFilter (Esc, or ✕) leaves the layer as it was. Another filter started replaces it; another tool armed, the brush moved onto the mask or off it, or any edit of the picture — an undo, another layer armed — lets it go unapplied, as a crop frame goes; meanwhile a drag on the canvas pans it. Only the filters with settings are set so: ${SETTABLE_FILTERS.join(', ')}. Refused where image.applyFilter is. Session state: not an undo step. Returns what image.get returns (filtering: the filter and its settings).`,
    input: withPath({
      filter: z.enum(SETTABLE_FILTERS).describe('The filter to set'),
    }),
    risk: 'read',
    unavailable: noProject,
    run: async ({ path, filter }) => {
      const { at } = await engineOf(path)
      // Shown over a gesture by hand under way, it would be refused and let go: waited out.
      await handsOff(at())
      const chosen = at()
      const state = stackOf(chosen)
      const { layer, surface } = cleared(filterOperation(filter, true), chosen, state)
      if (!layer) throw refusalError('noLayer', null)
      openDocument('image', chosen)
      // Its settings are Details': brought forward if another panel of its dock is in front.
      panelsStore.getState().show('details')
      startFilter(chosen, filter, { layerId: layer.id, surface }, state)
      return report(chosen)
    },
  }),
  defineAction({
    name: 'image.setFilter',
    title: 'actions.image.setFilter',
    description:
      'Changes settings of the filter being set on a picture (image.showFilter) — each one given, the others kept — as its rows in Details do; the canvas shows the result at the next frame. Refused when none is being set, and for a setting that filter does not read or out of its range (image.applyFilter says which reads what). Session state: not an undo step. Returns what image.get returns.',
    input: withPath({ ...SETTINGS }),
    risk: 'read',
    unavailable: noProject,
    run: ({ path, ...given }) => {
      const chosen = openPathOf(path)
      const views = useCanvasViews.getState()
      const pending = filteringOf(views, chosen)
      if (!pending) throw refusalError('noFilterSet', null)
      const settings = { ...pending.settings, ...defined(checked(pending.filter, given)) }
      views.setFiltering(chosen, { ...pending, settings })
      return report(chosen)
    },
  }),
  defineAction({
    name: 'image.cancelFilter',
    title: 'actions.image.cancelFilter',
    description:
      'Lets go of the filter being set on a picture (image.showFilter) without applying it — Esc or ✕ in its tab: the layer shows its own pixels again, the selection is kept. Refused when none is being set. Not an undo step. Returns what image.get returns.',
    input: withPath({}),
    risk: 'read',
    unavailable: noProject,
    run: ({ path }) => {
      const chosen = openPathOf(path)
      cleared('cancelFilter', chosen, stackOf(chosen))
      useCanvasViews.getState().setFiltering(chosen, null)
      return report(chosen)
    },
  }),
]
