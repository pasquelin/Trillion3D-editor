import {
  mdiArrowTopRight,
  mdiAutoFix,
  mdiBandage,
  mdiBlur,
  mdiBrush,
  mdiCheck,
  mdiCircleOutline,
  mdiClose,
  mdiCropFree,
  mdiCursorMove,
  mdiEllipse,
  mdiEraser,
  mdiEyedropperVariant,
  mdiFormatColorFill,
  mdiFormatText,
  mdiFormatTextVariant,
  mdiFountainPen,
  mdiGradientHorizontal,
  mdiHandBackRight,
  mdiImageFilterCenterFocus,
  mdiImagePlusOutline,
  mdiKnife,
  mdiLasso,
  mdiMedicalCottonSwab,
  mdiPencil,
  mdiRectangleOutline,
  mdiSelectDrag,
  mdiSelectionDrag,
  mdiSelectionMarker,
  mdiStamper,
  mdiStarOutline,
  mdiTriangleOutline,
  mdiVectorLine,
} from '@mdi/js'
import { commandHelpKey, commandTitleKey, type CommandId } from '@shared/domain/command'
import type { ToolbarItem, ToolMode } from '@/components/Toolbar/tools'
import type { SelectionShape } from '@/engines/canvas/canvasSelection'
import { SHAPE_KINDS, type LayerShape, type ShapeKind } from '@/engines/canvas/canvasState'
import type { CanvasTool } from '@/engines/canvas/canvasTool'
import { penCursor } from '@/engines/canvas/cursors'

/**
 * The image editor's tool column — AI Desktop Studio's `imageTools`, without its AI (the smart
 * selection, the comments and the model edits): what points, what frames, what selects, what
 * draws a shape, what paints, what types, then the eraser, the clone stamp and the two healing
 * brushes, the blur and sharpen brushes, the bucket and its gradient, and the eyedropper. The bar
 * itself is the shared `Toolbar`: nothing is drawn here.
 */

/**
 * The tools a person or an agent arms (`image.setTool`), one per button of a flyout: the engine's
 * tool and, for a selection or a shape, which one it draws.
 */
export type ImageToolId =
  | 'move'
  | 'hand'
  | 'crop'
  | 'slice'
  | 'selectRectangle'
  | 'selectEllipse'
  | 'selectLasso'
  | 'selectWand'
  | 'selectQuick'
  | 'shapeRectangle'
  | 'shapeLine'
  | 'shapeArrow'
  | 'shapeEllipse'
  | 'shapePolygon'
  | 'shapeStar'
  | 'brush'
  | 'pencil'
  | 'pen'
  | 'text'
  | 'textPath'
  | 'eraser'
  | 'clone'
  | 'heal'
  | 'spotHeal'
  | 'blur'
  | 'sharpen'
  | 'fill'
  | 'gradient'
  | 'picker'

/**
 * What arms what: the button (its group and mode), the command whose key arms it — the bar carries
 * no key of its own, it reads them off the registry, so a key remapped in the settings moves on the
 * button with it — and what the engine is handed.
 */
type ToolEntry = {
  id: ImageToolId
  command: CommandId
  group: string
  /** The button's mode it shows — for a shape, the shape it draws. */
  mode?: string
  tool: CanvasTool
  selection?: SelectionShape
}

const TOOL_ENTRIES: readonly ToolEntry[] = [
  {
    id: 'move',
    command: 'canvas.toolMove',
    group: 'pointer',
    mode: 'move',
    tool: 'move',
  },
  {
    id: 'hand',
    command: 'canvas.toolHand',
    group: 'pointer',
    mode: 'hand',
    tool: 'hand',
  },
  {
    id: 'crop',
    command: 'canvas.toolCrop',
    group: 'frame',
    mode: 'crop',
    tool: 'crop',
  },
  {
    id: 'slice',
    command: 'canvas.toolSlice',
    group: 'frame',
    mode: 'slice',
    tool: 'slice',
  },
  {
    id: 'selectRectangle',
    command: 'canvas.toolSelectRectangle',
    group: 'region',
    mode: 'rectangle',
    tool: 'select',
    selection: 'rect',
  },
  {
    id: 'selectEllipse',
    command: 'canvas.toolSelectEllipse',
    group: 'region',
    mode: 'ellipse',
    tool: 'select',
    selection: 'ellipse',
  },
  {
    id: 'selectLasso',
    command: 'canvas.toolSelectLasso',
    group: 'region',
    mode: 'lasso',
    tool: 'select',
    selection: 'lasso',
  },
  {
    id: 'selectWand',
    command: 'canvas.toolSelectWand',
    group: 'region',
    mode: 'wand',
    tool: 'wand',
  },
  {
    id: 'selectQuick',
    command: 'canvas.toolSelectQuick',
    group: 'region',
    mode: 'quick',
    tool: 'quickSelect',
  },
  {
    id: 'shapeRectangle',
    command: 'canvas.toolShapeRectangle',
    group: 'shape',
    mode: 'rectangle',
    tool: 'shape',
  },
  {
    id: 'shapeLine',
    command: 'canvas.toolShapeLine',
    group: 'shape',
    mode: 'line',
    tool: 'shape',
  },
  {
    id: 'shapeArrow',
    command: 'canvas.toolShapeArrow',
    group: 'shape',
    mode: 'arrow',
    tool: 'shape',
  },
  {
    id: 'shapeEllipse',
    command: 'canvas.toolShapeEllipse',
    group: 'shape',
    mode: 'ellipse',
    tool: 'shape',
  },
  {
    id: 'shapePolygon',
    command: 'canvas.toolShapePolygon',
    group: 'shape',
    mode: 'polygon',
    tool: 'shape',
  },
  {
    id: 'shapeStar',
    command: 'canvas.toolShapeStar',
    group: 'shape',
    mode: 'star',
    tool: 'shape',
  },
  {
    id: 'brush',
    command: 'canvas.toolBrush',
    group: 'paint',
    mode: 'brush',
    tool: 'brush',
  },
  {
    id: 'pencil',
    command: 'canvas.toolPencil',
    group: 'paint',
    mode: 'pencil',
    tool: 'pencil',
  },
  {
    id: 'pen',
    command: 'canvas.toolPen',
    group: 'paint',
    mode: 'pen',
    tool: 'pen',
  },
  {
    id: 'text',
    command: 'canvas.toolText',
    group: 'text',
    mode: 'text',
    tool: 'text',
  },
  {
    id: 'textPath',
    command: 'canvas.toolTextPath',
    group: 'text',
    mode: 'path',
    tool: 'textPath',
  },
  {
    id: 'eraser',
    command: 'canvas.toolEraser',
    group: 'eraser',
    tool: 'eraser',
  },
  {
    id: 'clone',
    command: 'canvas.toolClone',
    group: 'repair',
    mode: 'clone',
    tool: 'clone',
  },
  {
    id: 'heal',
    command: 'canvas.toolHeal',
    group: 'repair',
    mode: 'heal',
    tool: 'heal',
  },
  {
    id: 'spotHeal',
    command: 'canvas.toolSpotHeal',
    group: 'repair',
    mode: 'spotHeal',
    tool: 'spotHeal',
  },
  {
    id: 'blur',
    command: 'canvas.toolBlur',
    group: 'retouch',
    mode: 'blur',
    tool: 'blur',
  },
  {
    id: 'sharpen',
    command: 'canvas.toolSharpen',
    group: 'retouch',
    mode: 'sharpen',
    tool: 'sharpen',
  },
  {
    id: 'fill',
    command: 'canvas.toolFill',
    group: 'fill',
    mode: 'fill',
    tool: 'fill',
  },
  {
    id: 'gradient',
    command: 'canvas.toolGradient',
    group: 'fill',
    mode: 'gradient',
    tool: 'gradient',
  },
  {
    id: 'picker',
    command: 'canvas.toolPicker',
    group: 'picker',
    tool: 'picker',
  },
]

export const IMAGE_TOOL_IDS: readonly ImageToolId[] = TOOL_ENTRIES.map(entry => entry.id)

const entryOf = (id: ImageToolId): ToolEntry =>
  TOOL_ENTRIES.find(entry => entry.id === id) ?? TOOL_ENTRIES[0]

/** The entry a button of the column stands for: its group, showing `mode`. */
const entryAt = (group: string, mode?: string): ToolEntry | undefined =>
  TOOL_ENTRIES.find(entry => entry.group === group && entry.mode === mode)

/**
 * The shape group's last row, « Image… »: not a tool to arm but a command, which asks for a
 * picture of the project and places it as a layer — Photoshop's Place.
 */
const PLACE_MODE = 'image'

export const PLACE_IMAGE: CommandId = 'canvas.placeImage'

/** Whether a button of the column places a picture rather than arming a tool. */
export const placesImage = (group: string, mode?: string): boolean =>
  group === SHAPE_GROUP_ID && mode === PLACE_MODE

/** The command that arms a button, so the bar can ask the registry what key it wears. */
export const armingCommand = (group: string, mode?: string): CommandId | null =>
  placesImage(group, mode) ? PLACE_IMAGE : (entryAt(group, mode)?.command ?? null)

/** What a button of the column arms: its group's chosen mode, or the button's own tool. */
export const armedBy = (group: string, mode?: string): ImageToolId | null =>
  entryAt(group, mode)?.id ?? null

/** The other way round: the button that lights for an armed tool, and the mode it shows. */
export function groupOf(armed: ImageToolId): { group: string; mode?: string } {
  const { group, mode } = entryOf(armed)
  return { group, mode }
}

/**
 * What the engine is handed for an armed tool: its own tool, and the shape a selection or a shape
 * draws — the region group's three marquees are one engine tool with three gestures, and its wand
 * and its quick selection tools of their own.
 */
export function engineToolOf(armed: ImageToolId): {
  tool: CanvasTool
  selection: SelectionShape | null
  shape: ShapeKind | null
} {
  const { tool, selection, mode } = entryOf(armed)
  const shape = tool === 'shape' ? (SHAPE_KINDS.find(kind => kind === mode) ?? null) : null
  return { tool, selection: selection ?? null, shape }
}

/**
 * The shape tool: one mode per shape it draws, then a picture placed as a layer. Apart from the
 * column, because a shape layer reads its name and glyph off it (`shapeTool`).
 */
const SHAPE_GROUP_ID = 'shape'

const SHAPE_GROUP: ToolbarItem = {
  id: SHAPE_GROUP_ID,
  labelKey: 'imageTools.shape',
  descriptionKey: 'imageTools.shapeHint',
  icon: mdiRectangleOutline,
  separatorBefore: true,
  modes: [
    {
      id: 'rectangle',
      labelKey: 'imageTools.shapeRectangle',
      descriptionKey: 'imageTools.shapeRectangleHint',
      icon: mdiRectangleOutline,
    },
    {
      id: 'line',
      labelKey: 'imageTools.shapeLine',
      descriptionKey: 'imageTools.shapeLineHint',
      icon: mdiVectorLine,
    },
    {
      id: 'arrow',
      labelKey: 'imageTools.shapeArrow',
      descriptionKey: 'imageTools.shapeArrowHint',
      icon: mdiArrowTopRight,
    },
    {
      id: 'ellipse',
      labelKey: 'imageTools.shapeEllipse',
      descriptionKey: 'imageTools.shapeEllipseHint',
      icon: mdiCircleOutline,
    },
    {
      id: 'polygon',
      labelKey: 'imageTools.shapePolygon',
      descriptionKey: 'imageTools.shapePolygonHint',
      icon: mdiTriangleOutline,
    },
    {
      id: 'star',
      labelKey: 'imageTools.shapeStar',
      descriptionKey: 'imageTools.shapeStarHint',
      icon: mdiStarOutline,
    },
    {
      id: PLACE_MODE,
      labelKey: 'imageTools.shapeImage',
      descriptionKey: 'imageTools.shapeImageHint',
      icon: mdiImagePlusOutline,
    },
  ],
}

/** The pen, apart from the column: a path made a shape layer wears its glyph (`shapeTool`). */
const PEN_MODE: ToolMode = {
  id: 'pen',
  labelKey: 'imageTools.pen',
  descriptionKey: 'imageTools.penHint',
  icon: mdiFountainPen,
}

/**
 * The column's registry, grouped as ADS groups it. Hovering a group opens the rest of it; the
 * button itself arms the mode already showing.
 */
export const IMAGE_TOOLS: readonly ToolbarItem[] = [
  {
    id: 'pointer',
    labelKey: 'imageTools.pointer',
    descriptionKey: 'imageTools.pointerHint',
    icon: mdiCursorMove,
    modes: [
      {
        id: 'move',
        labelKey: 'imageTools.move',
        descriptionKey: 'imageTools.moveHint',
        icon: mdiCursorMove,
      },
      {
        id: 'hand',
        labelKey: 'imageTools.hand',
        descriptionKey: 'imageTools.handHint',
        icon: mdiHandBackRight,
      },
    ],
  },
  {
    id: 'frame',
    labelKey: 'imageTools.frame',
    descriptionKey: 'imageTools.frameHint',
    icon: mdiCropFree,
    modes: [
      {
        id: 'crop',
        labelKey: 'imageTools.crop',
        descriptionKey: 'imageTools.cropHint',
        icon: mdiCropFree,
      },
      {
        id: 'slice',
        labelKey: 'imageTools.slice',
        descriptionKey: 'imageTools.sliceHint',
        icon: mdiKnife,
      },
    ],
  },
  {
    id: 'region',
    labelKey: 'imageTools.region',
    descriptionKey: 'imageTools.regionHint',
    icon: mdiSelectDrag,
    modes: [
      {
        id: 'rectangle',
        labelKey: 'imageTools.selectRectangle',
        descriptionKey: 'imageTools.selectRectangleHint',
        icon: mdiSelectionDrag,
      },
      {
        id: 'ellipse',
        labelKey: 'imageTools.selectEllipse',
        descriptionKey: 'imageTools.selectEllipseHint',
        icon: mdiEllipse,
      },
      {
        id: 'lasso',
        labelKey: 'imageTools.selectLasso',
        descriptionKey: 'imageTools.selectLassoHint',
        icon: mdiLasso,
      },
      {
        id: 'wand',
        labelKey: 'imageTools.selectWand',
        descriptionKey: 'imageTools.selectWandHint',
        icon: mdiAutoFix,
      },
      {
        id: 'quick',
        labelKey: 'imageTools.selectQuick',
        descriptionKey: 'imageTools.selectQuickHint',
        icon: mdiSelectionMarker,
      },
    ],
  },
  SHAPE_GROUP,
  {
    id: 'paint',
    labelKey: 'imageTools.paint',
    descriptionKey: 'imageTools.paintHint',
    icon: mdiBrush,
    modes: [
      {
        id: 'brush',
        labelKey: 'imageTools.brush',
        descriptionKey: 'imageTools.brushHint',
        icon: mdiBrush,
      },
      {
        id: 'pencil',
        labelKey: 'imageTools.pencil',
        descriptionKey: 'imageTools.pencilHint',
        icon: mdiPencil,
      },
      PEN_MODE,
    ],
  },
  {
    id: 'text',
    labelKey: 'imageTools.text',
    descriptionKey: 'imageTools.textHint',
    icon: mdiFormatText,
    modes: [
      {
        id: 'text',
        labelKey: 'imageTools.text',
        descriptionKey: 'imageTools.textHint',
        icon: mdiFormatText,
      },
      {
        id: 'path',
        labelKey: 'imageTools.textPath',
        descriptionKey: 'imageTools.textPathHint',
        icon: mdiFormatTextVariant,
      },
    ],
  },
  {
    id: 'eraser',
    labelKey: 'imageTools.eraser',
    descriptionKey: 'imageTools.eraserHint',
    icon: mdiEraser,
    separatorBefore: true,
  },
  {
    id: 'repair',
    labelKey: 'imageTools.repair',
    descriptionKey: 'imageTools.repairHint',
    icon: mdiStamper,
    modes: [
      {
        id: 'clone',
        labelKey: 'imageTools.clone',
        descriptionKey: 'imageTools.cloneHint',
        icon: mdiStamper,
      },
      {
        id: 'heal',
        labelKey: 'imageTools.heal',
        descriptionKey: 'imageTools.healHint',
        icon: mdiBandage,
      },
      {
        id: 'spotHeal',
        labelKey: 'imageTools.spotHeal',
        descriptionKey: 'imageTools.spotHealHint',
        icon: mdiMedicalCottonSwab,
      },
    ],
  },
  {
    id: 'retouch',
    labelKey: 'imageTools.retouch',
    descriptionKey: 'imageTools.retouchHint',
    icon: mdiBlur,
    modes: [
      {
        id: 'blur',
        labelKey: 'imageTools.blur',
        descriptionKey: 'imageTools.blurHint',
        icon: mdiBlur,
      },
      {
        id: 'sharpen',
        labelKey: 'imageTools.sharpen',
        descriptionKey: 'imageTools.sharpenHint',
        icon: mdiImageFilterCenterFocus,
      },
    ],
  },
  {
    id: 'fill',
    labelKey: 'imageTools.fillGroup',
    descriptionKey: 'imageTools.fillGroupHint',
    icon: mdiFormatColorFill,
    modes: [
      {
        id: 'fill',
        labelKey: 'imageTools.fill',
        descriptionKey: 'imageTools.fillHint',
        icon: mdiFormatColorFill,
      },
      {
        id: 'gradient',
        labelKey: 'imageTools.gradient',
        descriptionKey: 'imageTools.gradientHint',
        icon: mdiGradientHorizontal,
      },
    ],
  },
  {
    id: 'picker',
    labelKey: 'imageTools.picker',
    descriptionKey: 'imageTools.pickerHint',
    icon: mdiEyedropperVariant,
  },
]

/**
 * Every tool with the command whose key arms it and the glyph its button wears in the column: the
 * Image menu's Tools rows, drawn as the column draws them.
 */
export function toolArming(): { tool: ImageToolId; command: CommandId; icon?: string }[] {
  return TOOL_ENTRIES.map(({ id, command, group, mode }) => {
    const button = IMAGE_TOOLS.find(entry => entry.id === group)
    const shown = mode ? button?.modes?.find(one => one.id === mode) : undefined
    return { tool: id, command, icon: shown?.icon ?? button?.icon }
  })
}

/** A button that runs a command: named and explained as the command is, wherever it is offered. */
const commandButton = (
  id: string,
  command: CommandId,
  icon: string,
): ToolbarItem & { command: CommandId } => ({
  id,
  command,
  labelKey: commandTitleKey(command),
  descriptionKey: commandHelpKey(command),
  icon,
  acts: true,
})

/**
 * Answering a frame the crop tool has drawn, in the options bar while one is (⏎ applies, Esc
 * cancels) — never in the column, where two greyed buttons would sit there the rest of the time.
 */
export const CROP_TOOLS: readonly (ToolbarItem & { command: CommandId })[] = [
  commandButton('cropApply', 'canvas.cropApply', mdiCheck),
  commandButton('cropCancel', 'canvas.cropCancel', mdiClose),
]

/** The same for a filter being set (⏎ applies, Esc lets it go), while one is, whatever the tool. */
export const FILTER_TOOLS: readonly (ToolbarItem & { command: CommandId })[] = [
  commandButton('filterApply', 'canvas.filterApply', mdiCheck),
  commandButton('filterCancel', 'canvas.filterCancel', mdiClose),
]

/**
 * The shape tool's mode that draws `shape` — its label and glyph: a shape layer is named after the
 * tool that drew it, and wears its glyph in Layers. A path made a shape wears the pen's.
 */
export function shapeTool(shape: LayerShape): Pick<ToolMode, 'labelKey' | 'icon'> {
  if (shape === 'path') return PEN_MODE
  return SHAPE_GROUP.modes?.find(mode => mode.id === shape) ?? SHAPE_GROUP
}

/** The mode each group opens armed with — its first row, as Figma's groups do. */
export const DEFAULT_MODES: Readonly<Record<string, string>> = Object.fromEntries(
  IMAGE_TOOLS.flatMap(tool => (tool.modes?.[0] ? [[tool.id, tool.modes[0].id]] : [])),
)

/**
 * What the pointer becomes over the canvas: the brushes draw their own ring, the hand grabs. No
 * native keyword says « eyedropper » or « bucket », so those two wear the glyph their button shows.
 */
export function cursorFor(armed: ImageToolId): string {
  if (armed === 'hand') return 'grab'
  if (armed === 'move') return 'move'
  if (armed === 'text') return 'text'
  // The engine turns it as the hand moves, to say what a press would do there.
  if (armed === 'pen') return penCursor('start')
  if (armed === 'textPath') return 'default'
  if (armed === 'fill') return iconCursor(mdiFormatColorFill, 4, 20)
  if (armed === 'picker') return iconCursor(mdiEyedropperVariant, 3, 21)
  return 'crosshair'
}

/** White on a dark outline, readable on any picture; `crosshair` where an image cursor is not. */
function iconCursor(path: string, hotspotX: number, hotspotY: number): string {
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24">` +
    `<path d="${path}" fill="#fff" stroke="#000" stroke-width="1"/></svg>`
  return `url("data:image/svg+xml;utf8,${encodeURIComponent(svg)}") ${hotspotX} ${hotspotY}, crosshair`
}
