import type { CommandId } from '@shared/domain/command'
import {
  mdiArrowAll,
  mdiArrowDown,
  mdiArrowDownBold,
  mdiArrowLeft,
  mdiArrowRight,
  mdiArrowUp,
  mdiArrowUpBold,
  mdiAxisArrow,
  mdiAxisArrowLock,
  mdiBone,
  mdiCircleHalfFull,
  mdiCircleOpacity,
  mdiCubeUnfolded,
  mdiThermometer,
  mdiContentCopy,
  mdiCropFree,
  mdiCubeOutline,
  mdiCursorDefaultOutline,
  mdiEyeCheckOutline,
  mdiEyeOffOutline,
  mdiEyeOutline,
  mdiFolderPlusOutline,
  mdiGrid,
  mdiHexagonOutline,
  mdiHumanMale,
  mdiLightbulbOn70,
  mdiLightbulbOutline,
  mdiMagnet,
  mdiResize,
  mdiSelectionEllipseRemove,
  mdiShapeOutline,
  mdiShapePlusOutline,
  mdiSphere,
  mdiSquareOpacity,
  mdiTrashCanOutline,
  mdiVectorDifference,
  mdiVectorDifferenceAb,
  mdiVectorIntersection,
  mdiVectorSquare,
  mdiVectorUnion,
  mdiVideo3d,
} from '@mdi/js'
import type { ToolbarItem, ToolMode } from '@/components/Toolbar/tools'
import type { ViewSide } from '@shared/domain/command'
import type { ProjectModules } from '@/engine/projectModules'
import {
  LIGHT_ITEMS,
  ALL_ITEMS,
  placeableIn,
  SHAPE_ITEMS,
  type PlacedIn,
  type PlaceItem,
} from '@/features/place/placeItems'
import { DISPLAY_GAPS, DISPLAY_MODES, type DisplayMode } from './displayModes'

/**
 * The tool column of the level viewport, ported from AI Desktop Studio's `sceneTools.ts`: the
 * same buttons, glyphs, groups and order. What the editor has no action for yet is declared all
 * the same and greyed — the bar never conceals what is coming.
 */

/** Arrows read as the direction the camera looks from, which is what the row promises. */
const VIEW_ICONS: Record<ViewSide, string> = {
  front: mdiArrowDown,
  back: mdiArrowUp,
  left: mdiArrowRight,
  right: mdiArrowLeft,
  top: mdiArrowDownBold,
  bottom: mdiArrowUpBold,
}

/** What a view of the quad layout wears in its own menu. The free one is the studio's cube. */
export const PANE_VIEW_ICONS: Record<'free' | ViewSide, string> = {
  free: mdiCubeOutline,
  ...VIEW_ICONS,
}

const DISPLAY_ICONS: Record<DisplayMode, string> = {
  shaded: mdiHexagonOutline,
  wireframe: mdiVectorSquare,
  both: mdiCubeUnfolded,
  solid: mdiCircleOpacity,
  material: mdiSphere,
  studio: mdiLightbulbOn70,
  matcap: mdiCircleHalfFull,
  density: mdiThermometer,
  ghost: mdiSquareOpacity,
  skeleton: mdiBone,
}

/** Named, because the viewport reads it back to draw the bar: a rename must not silently unlight it. */
export const NAVIGATE_TOOL = 'navigate'

/** `command` names the key the tooltip reads; a tool the editor cannot run yet has none. */
type ViewportTool = ToolbarItem & { command?: CommandId }

/** One row per way of drawing, as the studio's flyout lists them; what the engine cannot draw is greyed. */
const DISPLAY_TOOL_MODES: readonly ToolMode[] = DISPLAY_MODES.map(mode => ({
  id: mode,
  labelKey: `sceneDisplay.${mode}`,
  descriptionKey: DISPLAY_GAPS[mode] ?? `sceneDisplay.${mode}Hint`,
  icon: DISPLAY_ICONS[mode],
  disabled: DISPLAY_GAPS[mode] !== undefined,
}))

export const placeMode = (item: PlaceItem): ToolMode => ({
  id: item.key,
  labelKey: item.label,
  descriptionKey: item.description,
  icon: item.icon,
})

const OBJECT_ITEMS = ALL_ITEMS.filter(
  item => item.input.kind !== 'mesh' && item.input.kind !== 'light',
)

/** What each add menu lists, by its button. */
const ADD_ITEMS: Readonly<Record<string, readonly PlaceItem[]>> = {
  'add:meshes': SHAPE_ITEMS,
  'add:lights': LIGHT_ITEMS,
  'add:objects': OBJECT_ITEMS,
}

/**
 * What an add menu offers where it places: a model's, only what it holds; a sequence's own stage,
 * nothing only a scene holds; nothing of a module the project switched off (`placeableIn`).
 */
export const addableItems = (
  toolId: string,
  where: PlacedIn,
  modules: ProjectModules,
): readonly PlaceItem[] => (ADD_ITEMS[toolId] ?? []).filter(placeableIn(where, modules))

/**
 * What a level GAINS, one button per family, as the studio's `ADD_TOOLS`. The studio's figures
 * have no counterpart here yet: the button stays, greyed.
 */
export const ADD_TOOLS: readonly ToolbarItem[] = [
  {
    id: 'add:meshes',
    labelKey: 'sceneTools.addMesh',
    descriptionKey: 'sceneTools.addMeshHint',
    icon: mdiShapeOutline,
    modes: ADD_ITEMS['add:meshes']?.map(placeMode),
  },
  {
    id: 'add:lights',
    labelKey: 'sceneTools.addLight',
    descriptionKey: 'sceneTools.addLightHint',
    icon: mdiLightbulbOutline,
    modes: ADD_ITEMS['add:lights']?.map(placeMode),
  },
  {
    id: 'add:figures',
    labelKey: 'sceneTools.addFigure',
    descriptionKey: 'sceneTools.addFigureHint',
    icon: mdiHumanMale,
    disabled: true,
  },
  {
    id: 'add:objects',
    labelKey: 'sceneTools.addObject',
    descriptionKey: 'sceneTools.addObjectHint',
    icon: mdiShapePlusOutline,
    modes: ADD_ITEMS['add:objects']?.map(placeMode),
  },
]

/** The Place Actors item a row of those menus adds, or `null` for a row of any other group. */
export function addedItem(toolId: string, modeId: string): PlaceItem | null {
  if (!ADD_TOOLS.some(tool => tool.id === toolId)) return null
  return ALL_ITEMS.find(item => item.key === modeId) ?? null
}

/**
 * The column's registry, in the studio's order. What a hand reaches for WHILE manipulating; the
 * settings stay in the menus. The three transform modes are three buttons, not one flyout: one
 * switches between them by the minute.
 */
export const VIEWPORT_TOOLS: readonly ViewportTool[] = [
  {
    id: 'select',
    command: 'scene.select',
    labelKey: 'sceneTools.select',
    descriptionKey: 'sceneTools.selectHint',
    icon: mdiCursorDefaultOutline,
    // What a level GAINS stands above, and this is the rule under it — see `ADD_TOOLS`.
    separatorBefore: true,
  },
  {
    id: NAVIGATE_TOOL,
    command: 'scene.navigate',
    labelKey: 'sceneTools.navigate',
    descriptionKey: 'sceneTools.navigateHint',
    icon: mdiVideo3d,
  },
  {
    id: 'translate',
    command: 'scene.translate',
    labelKey: 'sceneTools.translate',
    descriptionKey: 'sceneTools.translateHint',
    icon: mdiArrowAll,
  },
  {
    id: 'rotate',
    command: 'scene.rotate',
    labelKey: 'sceneTools.rotate',
    descriptionKey: 'sceneTools.rotateHint',
    icon: mdiAxisArrow,
  },
  {
    id: 'scale',
    command: 'scene.scale',
    labelKey: 'sceneTools.scale',
    descriptionKey: 'sceneTools.scaleHint',
    icon: mdiResize,
  },
  // Toggles, not armed tools: neither replaces the transform mode, both qualify it.
  {
    id: 'snap',
    command: 'scene.snap',
    labelKey: 'sceneTools.snap',
    descriptionKey: 'sceneTools.snapHint',
    icon: mdiMagnet,
    separatorBefore: true,
  },
  {
    id: 'space',
    command: 'scene.space',
    labelKey: 'sceneTools.space',
    descriptionKey: 'sceneTools.spaceHint',
    icon: mdiAxisArrowLock,
  },
  // The three verbs of a selection.
  {
    id: 'duplicate',
    command: 'scene.duplicate',
    labelKey: 'commands.sceneDuplicate.title',
    descriptionKey: 'sceneTools.duplicateHint',
    icon: mdiContentCopy,
    separatorBefore: true,
    acts: true,
  },
  {
    id: 'group',
    command: 'scene.group',
    labelKey: 'commands.sceneGroup.title',
    descriptionKey: 'sceneTools.groupHint',
    icon: mdiFolderPlusOutline,
    acts: true,
  },
  {
    id: 'delete',
    command: 'scene.delete',
    labelKey: 'commands.sceneDelete.title',
    descriptionKey: 'sceneTools.deleteHint',
    icon: mdiTrashCanOutline,
    acts: true,
  },
  // What a selection becomes: the studio's booleans, which the editor has no solid for yet.
  {
    id: 'negate',
    labelKey: 'sceneTools.negate',
    descriptionKey: 'sceneTools.negateHint',
    icon: mdiSelectionEllipseRemove,
    separatorBefore: true,
    disabled: true,
  },
  {
    id: 'carve',
    labelKey: 'sceneTools.carve',
    descriptionKey: 'sceneTools.carveHint',
    icon: mdiVectorDifferenceAb,
    acts: true,
    disabled: true,
  },
  {
    id: 'weld',
    labelKey: 'sceneTools.weld',
    descriptionKey: 'sceneTools.weldHint',
    icon: mdiVectorUnion,
    acts: true,
    disabled: true,
  },
  {
    id: 'intersect',
    labelKey: 'sceneTools.intersect',
    descriptionKey: 'sceneTools.intersectHint',
    icon: mdiVectorIntersection,
    acts: true,
    disabled: true,
  },
  {
    id: 'separate',
    labelKey: 'sceneTools.separate',
    descriptionKey: 'sceneTools.separateHint',
    icon: mdiVectorDifference,
    acts: true,
    disabled: true,
  },
  // The one view setting worth a button: a modeller flips between shaded and wireframe several
  // times a minute. The grid and the engine's statistics stay in the View menu.
  {
    id: 'display',
    labelKey: 'sceneTools.display',
    descriptionKey: 'sceneTools.displayHint',
    icon: mdiHexagonOutline,
    separatorBefore: true,
    modes: DISPLAY_TOOL_MODES,
  },
  // A round trip of PLACEMENT, not a setting of the session: one goes to four views to put an
  // object down and comes straight back out. The six directions stay in the keys.
  {
    id: 'quad',
    command: 'scene.quad',
    labelKey: 'commands.sceneQuad.title',
    descriptionKey: 'sceneTools.quadHint',
    icon: mdiGrid,
  },
  {
    id: 'frame',
    command: 'scene.frame',
    labelKey: 'sceneTools.frame',
    descriptionKey: 'sceneTools.frameHint',
    icon: mdiCropFree,
    separatorBefore: true,
    acts: true,
  },
  // Beside framing: get to one thing, keep it alone, put the rest away.
  {
    id: 'isolate',
    command: 'scene.isolate',
    labelKey: 'commands.sceneIsolate.title',
    descriptionKey: 'sceneTools.isolateHint',
    icon: mdiEyeCheckOutline,
  },
  {
    id: 'hide',
    command: 'scene.hide',
    labelKey: 'commands.sceneHide.title',
    descriptionKey: 'sceneTools.hideHint',
    icon: mdiEyeOffOutline,
    acts: true,
  },
  {
    id: 'showAll',
    command: 'scene.showAll',
    labelKey: 'commands.sceneShowAll.title',
    descriptionKey: 'sceneTools.showAllHint',
    icon: mdiEyeOutline,
    acts: true,
  },
]
