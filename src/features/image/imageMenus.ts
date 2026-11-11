import {
  mdiAutoFix,
  mdiCloseCircleOutline,
  mdiArrowCollapseDown,
  mdiArrowDown,
  mdiArrowLeft,
  mdiArrowRight,
  mdiArrowUp,
  mdiBrush,
  mdiCircleHalfFull,
  mdiCheck,
  mdiClose,
  mdiEraserVariant,
  mdiFlipHorizontal,
  mdiFlipVertical,
  mdiFormatColorFill,
  mdiImageSizeSelectLarge,
  mdiImageSizeSelectSmall,
  mdiGrid,
  mdiLayersPlus,
  mdiLayersTripleOutline,
  mdiMagnet,
  mdiPanHorizontal,
  mdiRotate3dVariant,
  mdiRotateLeft,
  mdiRotateRight,
  mdiRuler,
  mdiSelectAll,
  mdiSelectInverse,
  mdiSwapHorizontal,
  mdiToolboxOutline,
  mdiVectorPolyline,
  mdiTune,
  mdiVectorLine,
  mdiBorderNoneVariant,
  mdiExport,
  mdiArrowCollapse,
  mdiArrowExpand,
  mdiArrowExpandAll,
  mdiBorderOutside,
  mdiFeather,
  mdiSelectColor,
  mdiSelectionEllipseArrowInside,
  mdiRepeat,
  mdiSquareRoundedOutline,
  mdiImagePlusOutline,
  mdiKnife,
  mdiCreation,
  mdiImageEditOutline,
  mdiResize,
  mdiImageRemoveOutline,
  mdiMagnifyPlusOutline,
  mdiVectorCurve,
} from '@mdi/js'
import type { CommandId } from '@shared/domain/command'
import { ZOOM_COMMANDS, ZOOM_ICONS, ZOOM_STEPS } from '@/components/zoomSteps'
import { ADJUSTMENT_KINDS, layerById } from '@/engines/canvas/canvasState'
import { STYLE_KINDS } from '@/engines/canvas/layerStyles'
import type { PictureFilterId } from '@/engines/canvas/pictureFilter'
import type { Refinement } from '@/engines/canvas/selectionRefine'
import { frontPathOf } from '@/features/shell/documents'
import { followAll, type Followed } from '@/features/shell/frontVerbs'
import type { MenuDef, MenuEntry, MenuRowEntry, MenuSubmenuEntry } from '@/features/shell/menus'
import { needs } from '@/features/shell/menuRefusals'
import { useAccounts } from '@/stores/accounts'
import { canvasEntryOf, useCanvases } from '@/stores/canvases'
import {
  canvasViewOf,
  pickedAdjustmentOf,
  pickedStyleOf,
  useCanvasViews,
} from '@/stores/canvasViews'
import { ADJUSTMENT_WORDS, STYLE_WORDS } from './components/layerWords'
import { FILTER_FAMILIES, FILTER_WORDS } from './components/filterWords'
import { useFilterMemory } from './filterMemory'
import { SETTABLE_FILTERS } from './filterSettings'
import { toolArming } from './imageTools'
import { aiKeyHeld, AI_OPERATIONS } from './aiActions'
import { AI_EDIT_IDS, AI_EDITS, type AiEdit } from './aiEdits'
import {
  adjustmentOperation,
  filterOperation,
  heldFor,
  pictureOperation,
  refusalTip,
  refusedBy,
  STYLE_OPERATIONS,
  type PictureOperationId,
} from './layerRules'

/**
 * The image editor's rows of the menu bar — ADS's « Image tools » and « Image » menus: every tool
 * and every operation of a picture, each the action an agent calls and the key it answers to. The
 * view's switches go to the Window menu, where the level keeps its own. Offered only while a
 * picture is in front (`pictureDocument`), and greyed saying what to do first.
 */

const PICTURE = 'pictureDocument'

const front = () => frontPathOf('image')

const views = () => useCanvasViews.getState()

/**
 * Why the picture at `path` cannot run `operation` now, in the words of a tooltip. First the wait
 * every operation on its stack shares — its pixels still being read: an edit asked now would wait,
 * and land after whatever is done meanwhile. Then the rule its action refuses by (`layerRules.ts`),
 * read off its stack, its active layer and the layers named — `layerIds`, a menu's, else the
 * selected ones — as its action reads them. The Image menu, Édition's verbs, the Layers panel and
 * Details' mask buttons all ask here, as a store snapshot on every frame: nothing is worked out
 * that the rule does not read.
 */
export function refusalAt(
  path: string,
  operation: PictureOperationId,
  layerIds?: readonly string[],
): string | null {
  const entry = canvasEntryOf(path)
  const busy = needs(entry?.ready === true, 'imageMenu.needs.loading')
  if (busy || !entry || !pictureOperation(operation).rule) return busy
  const { state } = entry
  const layers = layerIds?.flatMap(id => layerById(state, id) ?? [])
  const refused = refusedBy(operation, heldFor(operation, path, state, { layers }))
  return refused && refusalTip(refused)
}

/** What the bin takes: the selected layers, or the style or the adjustment picked under one. */
export type Removal = Extract<PictureOperationId, 'remove' | 'removeStyle' | 'removeAdjustment'>

/**
 * What the Layers panel's bin takes on the picture at `path` — and Delete, while the pen has no
 * anchor selected (`imageKeys.ts`): the style or adjustment picked in the panel while one is, else
 * the selected layers.
 */
export function removalOf(path: string): Removal {
  const state = canvasEntryOf(path)?.state
  const views = useCanvasViews.getState()
  if (state && pickedStyleOf(views, path, state)) return 'removeStyle'
  return state && pickedAdjustmentOf(views, path, state) ? 'removeAdjustment' : 'remove'
}

/** What `refusalAt` reads: the stacks in one store, the sessions in the other. */
export const PICTURE_STORES: readonly Followed[] = [useCanvases, useCanvasViews]

/** Follows what `refusalAt` reads. */
export const onPictureChange = (listener: () => void): (() => void) =>
  followAll(PICTURE_STORES, listener)

/** `refusalAt` for the picture in front. */
const refusedInFront = (operation: PictureOperationId) => (): string | null => {
  const path = front()
  return path && refusalAt(path, operation)
}

type ActionRow = Extract<MenuRowEntry, { type: 'action' }>

/** The row of a command no rule of the stack greys: named, explained and keyed by the command. */
const commandRow = (
  binding: CommandId,
  action: string,
  icon: string | undefined,
  extra: Partial<Omit<ActionRow, 'type' | 'label'>> = {},
): ActionRow => ({ type: 'action', action, icon, binding, ...extra })

/** What a row of the stack says: its command, or its own words, and what it adds to the input. */
type OperationFace = ({ binding: CommandId } | { label: string; help: string }) & {
  icon?: string
  input?: object
}

/** A row of an operation: its face as handed, and what runs it and greys it. */
type OperationRow<Face> = Face & {
  type: 'action'
  action: string
  input: object
  refuses: () => string | null
  follows: readonly Followed[]
}

/**
 * A row of an operation on the stack: its action and input, greyed as `refusalAt` says, and woken
 * in an open menu as the picture changes. Its face comes back as handed: the Layers panel draws
 * the adjustments' rows from their words and input.
 */
function operationRow<Face extends OperationFace>(
  operation: PictureOperationId,
  face: Face,
): OperationRow<Face> {
  const { action, input: always } = pictureOperation(operation)
  return {
    ...face,
    type: 'action',
    action,
    input: { ...always, ...face.input },
    refuses: refusedInFront(operation),
    follows: PICTURE_STORES,
  }
}

/** Each tool's row, its glyph the one its button wears in the column. */
const toolRows = (): MenuRowEntry[] =>
  toolArming().map(({ command, icon, tool }) =>
    commandRow(command, 'image.setTool', icon, { input: { tool } }),
  )

const nudge = (binding: CommandId, icon: string, dx: number, dy: number): MenuRowEntry =>
  operationRow('nudge', { binding, icon, input: { dx, dy } })

const turnRow = (
  label: string,
  help: string,
  icon: string,
  turn: 'left' | 'right' | 'half',
): MenuRowEntry => operationRow('rotate', { label, help, icon, input: { turn } })

const flipRow = (
  operation: 'flipPicture' | 'flipLayers',
  label: string,
  icon: string,
  axis: 'horizontal' | 'vertical',
): MenuRowEntry =>
  operationRow(operation, {
    label,
    help: operation === 'flipLayers' ? 'imageMenu.flipLayersHint' : 'imageMenu.flipPictureHint',
    icon,
    input: { axis },
  })

/** Image › Modify the selection, in Photoshop's order, each with its glyph and its words. */
const MODIFY_ROWS: readonly [how: Refinement, icon: string, label: string, help: string][] = [
  ['feather', mdiFeather, 'imageMenu.featherSelection', 'imageMenu.featherSelectionHint'],
  ['expand', mdiArrowExpand, 'imageMenu.expandSelection', 'imageMenu.expandSelectionHint'],
  ['contract', mdiArrowCollapse, 'imageMenu.contractSelection', 'imageMenu.contractSelectionHint'],
  ['smooth', mdiSquareRoundedOutline, 'imageMenu.smoothSelection', 'imageMenu.smoothSelectionHint'],
  ['border', mdiBorderOutside, 'imageMenu.borderSelection', 'imageMenu.borderSelectionHint'],
]

/** How far ⇧ and an arrow move, as in every image editor. */
const FAR = 10

const sep = { type: 'separator' } satisfies MenuEntry

/** Each model edit's row of Image › AI, written out: its words and its glyph. */
const AI_ROWS: Readonly<Record<AiEdit, { label: string; help: string; icon: string }>> = {
  regenerate: {
    label: 'imageAi.regenerate',
    help: 'imageAi.regenerateHint',
    icon: mdiImageEditOutline,
  },
  extend: { label: 'imageAi.extend', help: 'imageAi.extendHint', icon: mdiResize },
  cutout: { label: 'imageAi.cutout', help: 'imageAi.cutoutHint', icon: mdiImageRemoveOutline },
  upscale: { label: 'imageAi.upscale', help: 'imageAi.upscaleHint', icon: mdiMagnifyPlusOutline },
  vectorize: { label: 'imageAi.vectorize', help: 'imageAi.vectorizeHint', icon: mdiVectorCurve },
}

/**
 * What greys a model edit's row: no key for its operation first — nothing else matters without
 * one —, then the picture's own rule (`layerRules.ts`). Woken by the keys as by the picture.
 */
const aiRefusal = (edit: AiEdit) => (): string | null =>
  needs(aiKeyHeld(AI_EDITS[edit].role), 'imageAi.needs.key') ??
  refusedInFront(AI_OPERATIONS[edit])()

const AI_STORES: readonly Followed[] = [...PICTURE_STORES, useAccounts]

/**
 * Image › AI: each edit prepared in the Generator (`image.prepareAiEdit`), nothing spent before
 * Generate. Extend asks its margins first.
 */
const AI_ENTRIES: readonly MenuRowEntry[] = AI_EDIT_IDS.map((edit): MenuRowEntry => {
  const face = { ...AI_ROWS[edit], refuses: aiRefusal(edit), follows: AI_STORES }
  if (edit === 'extend') return { type: 'command', command: 'aiExtend', ...face }
  return { ...operationRow(AI_OPERATIONS[edit], AI_ROWS[edit]), ...face }
})

/** A row adding something to the active layer, in an Image submenu and in the Layers panel. */
export type AddEntry = OperationRow<{ label: string; help: string; icon: string }>

/**
 * One row per kind of adjustment, each adding it to the active layer, which it grades alone: Image
 * › Adjustments, and the Layers panel's « Add an adjustment », which draws these same rows.
 */
export const ADJUSTMENT_ENTRIES: readonly AddEntry[] = ADJUSTMENT_KINDS.map(kind =>
  operationRow(adjustmentOperation(kind), {
    label: ADJUSTMENT_WORDS[kind].label,
    help: ADJUSTMENT_WORDS[kind].hint,
    icon: mdiTune,
    input: { kind },
  }),
)

/**
 * One row per layer style, each adding it to the active layer — or switching it on —, greyed where
 * it is drawn already: Image › Layer Styles, and the Layers panel's « Add a style », which draws
 * these same rows.
 */
export const STYLE_ENTRIES: readonly AddEntry[] = STYLE_KINDS.map(kind =>
  operationRow(STYLE_OPERATIONS[kind], {
    label: STYLE_WORDS[kind].label,
    help: STYLE_WORDS[kind].hint,
    icon: STYLE_WORDS[kind].icon,
  }),
)

export const IMAGE_MENU: MenuDef = {
  id: 'image',
  label: 'imageMenu.title',
  requires: PICTURE,
  entries: [
    {
      type: 'submenu',
      label: 'imageMenu.tools',
      icon: mdiToolboxOutline,
      entries: [
        ...toolRows(),
        commandRow('canvas.brushSmaller', 'image.setTool', mdiBrush, {
          input: { resize: 'smaller' },
        }),
        commandRow('canvas.brushLarger', 'image.setTool', mdiBrush, {
          input: { resize: 'larger' },
        }),
        commandRow('canvas.swapColors', 'image.swapColors', mdiSwapHorizontal),
        commandRow('canvas.resetColors', 'image.resetColors', mdiCircleHalfFull),
      ],
    },
    sep,
    // Every row from here changes the stack: each waits for the picture, then its own rule.
    operationRow('addLayer', { binding: 'canvas.newLayer', icon: mdiLayersPlus }),
    // The picker first, then the action: a person chooses the picture placed.
    {
      type: 'command',
      command: 'placeImage',
      binding: 'canvas.placeImage',
      icon: mdiImagePlusOutline,
      refuses: refusedInFront('placeImage'),
      follows: PICTURE_STORES,
    },
    // A model's edit of the picture, landing as a layer above the active one.
    { type: 'submenu', label: 'imageMenu.ai', icon: mdiCreation, entries: [...AI_ENTRIES] },
    // Each an adjustment of the active layer, grading it alone — as the Layers panel's adjustments.
    {
      type: 'submenu',
      label: 'imageMenu.adjustments',
      icon: mdiTune,
      entries: [...ADJUSTMENT_ENTRIES],
    },
    // Each an effect drawn around or over the active layer — a row under it in the Layers panel —,
    // then one clearing them all.
    {
      type: 'submenu',
      label: 'imageMenu.layerStyles',
      icon: mdiAutoFix,
      entries: [
        ...STYLE_ENTRIES,
        operationRow('clearStyles', {
          label: 'imageMenu.clearStyles',
          help: 'imageMenu.clearStylesHint',
          icon: mdiCloseCircleOutline,
        }),
      ],
    },
    // The whole picture turned or mirrored; the selected layers mirrored, each in place.
    {
      type: 'submenu',
      label: 'imageMenu.transform',
      icon: mdiRotateRight,
      entries: [
        turnRow('imageMenu.rotateLeft', 'imageMenu.rotateLeftHint', mdiRotateLeft, 'left'),
        turnRow('imageMenu.rotateRight', 'imageMenu.rotateRightHint', mdiRotateRight, 'right'),
        turnRow('imageMenu.rotateHalf', 'imageMenu.rotateHalfHint', mdiRotate3dVariant, 'half'),
        flipRow('flipPicture', 'imageMenu.flipPictureH', mdiFlipHorizontal, 'horizontal'),
        flipRow('flipPicture', 'imageMenu.flipPictureV', mdiFlipVertical, 'vertical'),
        flipRow('flipLayers', 'imageMenu.flipLayersH', mdiFlipHorizontal, 'horizontal'),
        flipRow('flipLayers', 'imageMenu.flipLayersV', mdiFlipVertical, 'vertical'),
      ],
    },
    // A size typed exactly is Details › Image with « Rééchantillonner » on.
    {
      type: 'submenu',
      label: 'imageMenu.imageSize',
      icon: mdiImageSizeSelectLarge,
      entries: [
        operationRow('scaleHalf', {
          label: 'imageMenu.scaleHalf',
          help: 'imageMenu.scaleHint',
          icon: mdiImageSizeSelectSmall,
        }),
        operationRow('scaleDouble', {
          label: 'imageMenu.scaleDouble',
          help: 'imageMenu.scaleHint',
          icon: mdiImageSizeSelectLarge,
        }),
      ],
    },
    // ⌘A in the Layers panel; on the canvas ⌘A selects its pixels.
    operationRow('selectLayers', {
      label: 'imageMenu.selectAllLayers',
      help: 'imageMenu.selectAllLayersHint',
      icon: mdiSelectAll,
      input: { mode: 'all' },
    }),
    operationRow('mergeDown', { binding: 'canvas.mergeDown', icon: mdiArrowCollapseDown }),
    operationRow('flatten', { binding: 'canvas.flatten', icon: mdiLayersTripleOutline }),
    sep,
    operationRow('invertSelection', { binding: 'canvas.invertSelection', icon: mdiSelectInverse }),
    // Photoshop's Select › Modify, Grow and Similar: by the bar's radius, at the wand's tolerance.
    {
      type: 'submenu',
      label: 'imageMenu.modifySelection',
      icon: mdiSelectionEllipseArrowInside,
      entries: [
        ...MODIFY_ROWS.map(([how, icon, label, help]) =>
          operationRow('modifySelection', { label, help, icon, input: { how } }),
        ),
        operationRow('growSelection', {
          label: 'imageMenu.growSelection',
          help: 'imageMenu.growSelectionHint',
          icon: mdiArrowExpandAll,
          input: { contiguous: true },
        }),
        operationRow('growSelection', {
          label: 'imageMenu.similarSelection',
          help: 'imageMenu.similarSelectionHint',
          icon: mdiSelectColor,
          input: { contiguous: false },
        }),
      ],
    },
    operationRow('fill', { binding: 'canvas.fill', icon: mdiFormatColorFill }),
    operationRow('fill', {
      binding: 'canvas.clear',
      icon: mdiEraserVariant,
      input: { color: 'transparent' },
    }),
    {
      type: 'submenu',
      label: 'imageMenu.nudge',
      icon: mdiPanHorizontal,
      entries: [
        nudge('canvas.nudgeLeft', mdiArrowLeft, -1, 0),
        nudge('canvas.nudgeRight', mdiArrowRight, 1, 0),
        nudge('canvas.nudgeUp', mdiArrowUp, 0, -1),
        nudge('canvas.nudgeDown', mdiArrowDown, 0, 1),
        nudge('canvas.nudgeLeftFar', mdiArrowLeft, -FAR, 0),
        nudge('canvas.nudgeRightFar', mdiArrowRight, FAR, 0),
        nudge('canvas.nudgeUpFar', mdiArrowUp, 0, -FAR),
        nudge('canvas.nudgeDownFar', mdiArrowDown, 0, FAR),
      ],
    },
    sep,
    operationRow('crop', { binding: 'canvas.cropApply', icon: mdiCheck }),
    operationRow('cancelCrop', { binding: 'canvas.cropCancel', icon: mdiClose }),
    operationRow('endSubpath', { binding: 'canvas.endSubpath', icon: mdiVectorPolyline }),
    operationRow('clearGuides', { binding: 'canvas.clearGuides', icon: mdiBorderNoneVariant }),
  ],
}

/**
 * A filter's row: set in Details, named with « … », when it has settings to set; else applied at
 * once. Greyed where painting is refused — the normal map on a mask too — saying what to do first.
 */
function filterRow(filter: PictureFilterId): MenuRowEntry {
  const { row, hint, icon } = FILTER_WORDS[filter]
  const face = { label: row, help: hint, icon, input: { filter } }
  return operationRow(filterOperation(filter, SETTABLE_FILTERS.includes(filter)), face)
}

/**
 * Photoshop's « Filtre », while a picture is in front: Last filter (⌃⌥F) first, then a submenu per
 * family, then the filter being set applied (⏎) or let go — the options bar's ✓ and ✕. Each runs
 * on the active layer's pixels — or its mask while the tab paints the mask — cut to the selection,
 * as one undo step.
 */
export const FILTER_MENU: MenuDef = {
  id: 'filter',
  label: 'imageFilter.title',
  requires: PICTURE,
  entries: [
    // Wakes when a filter is applied, by hand or by an agent: it has one to repeat then.
    {
      ...operationRow('repeatFilter', { binding: 'canvas.lastFilter', icon: mdiRepeat }),
      follows: [...PICTURE_STORES, useFilterMemory],
    },
    sep,
    ...FILTER_FAMILIES.map(({ label, icon, filters }): MenuEntry => ({
      type: 'submenu',
      label,
      icon,
      entries: filters.map(filterRow),
    })),
    sep,
    operationRow('applyPending', { binding: 'canvas.filterApply', icon: mdiCheck }),
    operationRow('cancelFilter', { binding: 'canvas.filterCancel', icon: mdiClose }),
  ],
}

/** What the tab shows over the picture, each a field of `image.setView` with its key and glyph. */
const VIEW_SWITCHES: readonly [
  field: 'rulers' | 'guides' | 'snap' | 'grid',
  command: CommandId,
  icon: string,
][] = [
  ['rulers', 'canvas.rulers', mdiRuler],
  ['guides', 'canvas.guides', mdiVectorLine],
  ['snap', 'canvas.snap', mdiMagnet],
  ['grid', 'canvas.grid', mdiGrid],
]

/**
 * The picture's rows of the Window menu: its zoom, then what its tab shows over it — switches of
 * its own view, ticked from the picture in front and followed in its store while the menu is open.
 */
export const IMAGE_VIEW_ROWS: readonly MenuEntry[] = [
  ...ZOOM_STEPS.map(zoom =>
    commandRow(ZOOM_COMMANDS[zoom], 'image.zoom', ZOOM_ICONS[zoom], {
      requires: PICTURE,
      input: { zoom },
    }),
  ),
  ...VIEW_SWITCHES.map(([field, command, icon]): MenuRowEntry => ({
    type: 'toggle',
    requires: PICTURE,
    checked: () => canvasViewOf(views(), front() ?? '')[field],
    store: useCanvasViews,
    action: 'image.setView',
    field,
    icon,
    binding: command,
  })),
]

/**
 * File › Export the picture: its label, its action, what it does, the rule it is greyed by — as
 * it shows, gradings drawn in, its layers one by one for a `.psd` — and the quality it asks.
 */
const PICTURE_EXPORTS: readonly [string, string, PictureOperationId, number?][] = [
  ['image.exportPng', 'image.exportPngHint', 'exportPng'],
  ['image.exportJpegMax', 'image.exportJpegHint', 'exportJpeg', 1],
  ['image.exportJpegHigh', 'image.exportJpegHint', 'exportJpeg', 0.9],
  ['image.exportJpegLight', 'image.exportJpegHint', 'exportJpeg', 0.7],
  ['image.exportWebpHigh', 'image.exportWebpHint', 'exportWebp', 0.9],
  ['image.exportWebpLight', 'image.exportWebpHint', 'exportWebp', 0.7],
  ['image.exportPsd', 'image.exportPsdHint', 'exportPsd'],
]

/** File › Export, a picture's formats while one is in front: written beside it, never over anything. */
export const IMAGE_EXPORT_MENU: MenuSubmenuEntry = {
  type: 'submenu',
  requires: PICTURE,
  label: 'image.exportMenu',
  icon: mdiExport,
  entries: [
    ...PICTURE_EXPORTS.map(([label, help, operation, quality]) =>
      operationRow(operation, { label, help, input: quality === undefined ? {} : { quality } }),
    ),
    // Its slices cut out, each a PNG of its own with the atlas that names them.
    operationRow('exportSlices', {
      label: 'image.exportSlices',
      help: 'image.exportSlicesHint',
      icon: mdiKnife,
    }),
  ],
}
