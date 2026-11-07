import {
  mdiAirplane,
  mdiPerspectiveLess,
  mdiArrowCollapseDown,
  mdiArrowExpandAll,
  mdiCameraMarkerOutline,
  mdiCrosshairsGps,
  mdiLockOutline,
  mdiBookmarkOutline,
  mdiBookmarkPlusOutline,
  mdiBookmarkRemoveOutline,
  mdiSelectionDrag,
  mdiClipboardOutline,
  mdiContentCut,
  mdiContentPaste,
  mdiEyeCheckOutline,
  mdiEyeOffOutline,
  mdiEyeOutline,
  mdiEyeSettingsOutline,
  mdiFileTree,
  mdiFolderRemoveOutline,
  mdiFullscreen,
  mdiGamepadVariantOutline,
  mdiImageFilterHdr,
  mdiLinkVariant,
  mdiSelectGroup,
  mdiTagOutline,
  mdiWeatherFog,
  mdiAccountOutline,
  mdiFlaskOutline,
  mdiSchoolOutline,
  mdiCubeScan,
  mdiFolderDownloadOutline,
  mdiTune,
  mdiArrowAll,
  mdiAxisArrowLock,
  mdiCropFree,
  mdiCameraOutline,
  mdiCodeBraces,
  mdiContentCopy,
  mdiContentSave,
  mdiContentSaveEdit,
  mdiCubeOutline,
  mdiCreation,
  mdiCursorDefaultOutline,
  mdiTrashCanOutline,
  mdiExport,
  mdiFolderOpenOutline,
  mdiFolderMultiplePlusOutline,
  mdiFolderPlusOutline,
  mdiPlus,
  mdiFilePlusOutline,
  mdiGrid,
  mdiImport,
  mdiKeyboardOutline,
  mdiLightbulbOnOutline,
  mdiMagnet,
  mdiPackageVariantClosed,
  mdiMotionPlayOutline,
  mdiPlay,
  mdiRedo,
  mdiRobotOutline,
  mdiSelectAll,
  mdiSelectionOff,
  mdiFolderSearchOutline,
  mdiShapeOutline,
  mdiStop,
  mdiTarget,
  mdiUndo,
  mdiVectorSquare,
  mdiWeatherSunny,
  mdiAxisArrow,
  mdiResize,
  mdiInformationOutline,
  mdiCheckAll,
  mdiFileTreeOutline,
  mdiCog,
  mdiChartLine,
  mdiSpeaker,
  mdiSurroundSound,
  mdiVolumeHigh,
} from '@mdi/js'
import { KIND_ICON } from '@/features/content/kindStyle'
import { SHOW_FLAGS, type ShowFlag } from '@/features/viewport/showFlags'
import { bookmarkMissing } from '@/features/viewport/bookmarkRows'
import {
  needsAttachment,
  needsChildren,
  needsEditorView,
  needsGroup,
  needsIsolationTarget,
  needsPilotTarget,
  needsProject,
  needsSelection,
  noGame,
  nothingHidden,
  nothingSelected,
  nothingToRedo,
  nothingToUndo,
} from './menuRefusals'
import { CREATABLES, kindFacts, type CreatableKind } from '@/features/document/creatable'
import type { LightType, Shape } from '@/model/level'
import {
  BOOKMARK_DIGITS,
  commandDescriptor,
  type CommandId as KeyCommandId,
} from '@shared/domain/command'
import { FACE_SIZES } from '@shared/domain/skybox'
import { skyExportRefusal } from '@/features/skybox/skyboxDocuments'
import type { CommandId } from './commands'
import type { FrontVerb } from './frontVerbs'
import {
  meets,
  PANELS_ONCE,
  panelRefusal,
  panelSpec,
  type PanelId,
  type PanelRequirement,
  type PanelState,
} from './panels'

/**
 * The menu bar, as data: the same entries feed the menus, the shortcuts and the command list.
 * An entry runs an action (agents reach the very same thing) or a command (a dialog first).
 * `binding` names the keyboard command it is the row of: its key is read from the active keymap
 * (`stores/bindings.ts`), never written here, and its explanation is the command's own.
 * `help` is the explanation of a row no command carries — every row has one or the other, as
 * every row of the studio's menus has a tooltip (`menus.test.ts`).
 * `requires` is the tab a row, a submenu or a whole menu acts on, as a panel's placement says it
 * (`panels.ts`): with another tab in front it is not shown, and its key does nothing — ADS's
 * `sceneEditItems`, empty outside a scene.
 */
type MenuRowFields = {
  label: string
  icon?: string
  help?: string
  requires?: PanelRequirement
  /** Why this row cannot run now beyond what its action says: a bookmark slot left empty. */
  refuses?: () => string | null
}

/** What a toggle row ticks: the editor's own switches, the Game View and the show flags. */
export type ToggleSetting =
  | 'grid'
  | 'snapping'
  | 'local'
  | 'stats'
  | 'realtimeAudio'
  | 'realtime'
  | 'gameView'
  | 'immersive'
  | 'following'
  | 'projection'
  | 'maximized'
  | `show:${ShowFlag}`

export type MenuRowEntry = MenuRowFields &
  (
    | {
        type: 'action'
        action: string
        input?: unknown
        binding?: KeyCommandId
        /**
         * What the row does on any tab: that tab's own command (`frontVerbs.ts`), `action` being
         * the level's. Greyed, saying so, on a tab that has none.
         */
        front?: FrontVerb
      }
    | { type: 'command'; command: CommandId; binding?: KeyCommandId }
    /** A kind of document, made in the « Nouveau document » window opened on its section. */
    | { type: 'create'; kind: CreatableKind; binding?: KeyCommandId }
    | { type: 'panel'; panel: PanelId }
    | {
        type: 'toggle'
        setting: ToggleSetting
        binding?: KeyCommandId
      }
  )

/**
 * A row whose rows hang to its right — File › New file ▸. One level, as the studio's context menu
 * groups are: rows only, and each one runs a command, so a row can be rewired without the menu.
 */
export type MenuSubmenuEntry = {
  type: 'submenu'
  label: string
  icon: string
  entries: MenuRowEntry[]
  requires?: PanelRequirement
}

export type MenuEntry =
  MenuRowEntry | MenuSubmenuEntry | { type: 'separator' } | { type: 'heading'; label: string }

/** The show flags the Game View draws none of, so their switch waits on leaving it (`viewport.ts`). */
const GAME_VIEW_DROPS: ReadonlySet<ShowFlag> = new Set<ShowFlag>(['icons', 'volumes', 'bounds'])

/**
 * Every row a menu runs, its submenus' included, each carrying the tab its menu or submenu asks
 * for: the shortcuts and the tests read them all.
 */
export function menuRows(menu: MenuDef): MenuRowEntry[] {
  const within = (entry: MenuRowEntry, requires?: PanelRequirement): MenuRowEntry =>
    entry.requires || !requires ? entry : { ...entry, requires }
  return menu.entries.flatMap(entry =>
    entry.type === 'submenu'
      ? entry.entries.map(row => within(row, entry.requires ?? menu.requires))
      : entry.type === 'separator' || entry.type === 'heading'
        ? []
        : [within(entry, menu.requires)],
  )
}

/** The key of what a row does, for its tooltip: its own, or its keyboard command's. */
export function entryHelpKey(entry: MenuRowEntry): string | undefined {
  if (entry.help) return entry.help
  return 'binding' in entry && entry.binding ? commandDescriptor(entry.binding)?.helpKey : undefined
}

export type MenuDef = {
  id: string
  label: string
  entries: MenuEntry[]
  requires?: PanelRequirement
}

/**
 * Whether a row is offered with this tab in front: what it asks for, and for a panel, a placement
 * the tab meets — ADS's Window › Tools lists the tools of the workspace in front, no other.
 */
export function entryShown(entry: MenuEntry, state: PanelState): boolean {
  if (entry.type === 'separator' || entry.type === 'heading') return true
  if (!meets(entry.requires, state)) return false
  return entry.type !== 'panel' || panelRefusal(entry.panel, state) === null
}

/** A menu's rows offered with this tab in front, no rule left at an end or beside another. */
function shownEntries(entries: readonly MenuEntry[], state: PanelState): MenuEntry[] {
  const kept = entries.flatMap((entry): MenuEntry[] => {
    if (!entryShown(entry, state)) return []
    if (entry.type !== 'submenu') return [entry]
    const rows = entry.entries.filter(row => entryShown(row, state))
    return rows.length ? [{ ...entry, entries: rows }] : []
  })
  // A heading with nothing under it goes, then the rules the hidden rows left behind.
  const headed = kept.filter(
    (entry, at) =>
      entry.type !== 'heading' || ![undefined, 'heading', 'separator'].includes(kept[at + 1]?.type),
  )
  return headed.filter(
    (entry, at) =>
      entry.type !== 'separator' ||
      (at > 0 && at < headed.length - 1 && headed[at + 1]?.type !== 'separator'),
  )
}

/** The menu bar with this tab in front: its menus and rows that work there, no other. */
export const shownMenus = (state: PanelState): MenuDef[] =>
  MENUS.filter(menu => meets(menu.requires, state)).flatMap(menu => {
    const entries = shownEntries(menu.entries, state)
    return entries.length ? [{ ...menu, entries }] : []
  })

const sep = { type: 'separator' } satisfies MenuEntry

/** What the level's own rows act on: the level, or a sequence docked under its viewport. */
const SCENE: PanelRequirement = 'levelDocument'

const SHAPE_ICONS: Record<Shape, string> = {
  box: mdiCubeOutline,
  sphere: mdiShapeOutline,
  cylinder: mdiShapeOutline,
  cone: mdiShapeOutline,
  torus: mdiShapeOutline,
  plane: mdiVectorSquare,
  capsule: mdiShapeOutline,
}

const LIGHT_LIST: LightType[] = [
  'directional',
  'point',
  'spot',
  'rectArea',
  'ambient',
  'hemisphere',
]

const SHOW_FLAG_ICONS: Record<ShowFlag, string> = {
  icons: mdiTagOutline,
  volumes: mdiCubeOutline,
  bounds: mdiSelectionDrag,
  fog: mdiWeatherFog,
  postProcess: mdiImageFilterHdr,
}

export const MENUS: MenuDef[] = [
  {
    id: 'app',
    label: 'menus.app',
    entries: [
      {
        type: 'command',
        label: 'menus.items.about',
        command: 'about',
        icon: mdiInformationOutline,
        help: 'menus.hints.about',
      },
      sep,
      {
        type: 'command',
        label: 'menus.items.shortcuts',
        command: 'shortcuts',
        icon: mdiKeyboardOutline,
        binding: 'app.shortcuts',
      },
    ],
  },
  {
    id: 'file',
    label: 'menus.file',
    entries: [
      // ADS's three (`templateFile.ts` › `documentItems`): New… asks what to make, New project…
      // opens the project's section, New file ▸ names the kind. All of them the one « Nouveau
      // document » window, each on its own section; a folder is no document, and stays the
      // Content Browser's.
      {
        type: 'command',
        label: 'menu.newDocument',
        command: 'newDocument',
        icon: mdiPlus,
        binding: 'app.new',
      },
      {
        type: 'command',
        label: 'menu.newProject',
        command: 'newProject',
        icon: mdiFolderMultiplePlusOutline,
        binding: 'project.new',
      },
      {
        type: 'submenu',
        label: 'menu.newFile',
        icon: mdiFilePlusOutline,
        // Derived from the kinds table, never relisted: a kind added there gets its row here.
        entries: CREATABLES.map(kind => ({
          type: 'create',
          kind,
          label: `documents.kinds.${kind}`,
          icon: KIND_ICON[kind],
          binding: kindFacts(kind).command,
        })),
      },
      sep,
      {
        type: 'command',
        label: 'menus.items.openProject',
        command: 'openProject',
        icon: mdiFolderOpenOutline,
        binding: 'project.open',
      },
      {
        type: 'action',
        label: 'menus.items.openFolder',
        action: 'project.openFolder',
        icon: mdiFolderOpenOutline,
        binding: 'project.openFolder',
      },
      {
        type: 'command',
        label: 'menus.items.importProject',
        command: 'importProject',
        icon: mdiImport,
        binding: 'project.import',
      },
      sep,
      {
        type: 'action',
        front: 'save',
        help: 'menus.hints.save',
        label: 'menus.items.save',
        action: 'level.save',
        icon: mdiContentSave,
        binding: 'level.save',
      },
      {
        type: 'command',
        requires: SCENE,
        label: 'menus.items.saveAs',
        command: 'saveLevelAs',
        icon: mdiContentSaveEdit,
        binding: 'level.saveAs',
      },
      sep,
      {
        type: 'command',
        refuses: needsProject,
        label: 'menus.items.importAssets',
        command: 'importAssets',
        icon: mdiImport,
        binding: 'assets.import',
      },
      // ADS's File › Export › Sky: a sky's rows, with a sky in front.
      {
        type: 'submenu',
        requires: 'skybox',
        label: 'skybox.exportMenu',
        icon: mdiExport,
        entries: [
          ...FACE_SIZES.map((size): MenuRowEntry => ({
            type: 'action',
            label: `skybox.exportFaces${size}`,
            action: 'skybox.export',
            input: { command: { kind: 'faces', size } },
            help: 'skybox.exportFacesHint',
            refuses: skyExportRefusal,
          })),
          {
            type: 'action',
            label: 'skybox.exportHdr',
            action: 'skybox.export',
            input: { command: { kind: 'panorama', target: 'sky.hdr' } },
            help: 'skybox.exportPanoramaHint',
            refuses: skyExportRefusal,
          },
          {
            type: 'action',
            label: 'skybox.exportExr',
            action: 'skybox.export',
            input: { command: { kind: 'panorama', target: 'sky.exr' } },
            help: 'skybox.exportPanoramaHint',
            refuses: skyExportRefusal,
          },
        ],
      },
      sep,
      {
        type: 'command',
        refuses: needsProject,
        label: 'menus.items.closeProject',
        command: 'closeProject',
        binding: 'project.close',
      },
    ],
  },
  {
    id: 'edit',
    label: 'menus.edit',
    entries: [
      {
        type: 'action',
        refuses: nothingToUndo,
        front: 'undo',
        help: 'menus.hints.undo',
        label: 'menus.items.undo',
        action: 'level.undo',
        icon: mdiUndo,
        binding: 'scene.undo',
      },
      {
        type: 'action',
        refuses: nothingToRedo,
        front: 'redo',
        label: 'menus.items.redo',
        action: 'level.redo',
        icon: mdiRedo,
        binding: 'scene.redo',
      },
      sep,
      // AI Desktop Studio's clipboard, which copies between levels too.
      {
        type: 'action',
        refuses: needsSelection,
        front: 'cut',
        help: 'menus.hints.cut',
        label: 'commands.sceneCut.title',
        action: 'level.cut',
        icon: mdiContentCut,
        binding: 'scene.cut',
      },
      {
        type: 'action',
        refuses: needsSelection,
        front: 'copy',
        help: 'menus.hints.copy',
        label: 'commands.sceneCopy.title',
        action: 'level.copy',
        icon: mdiClipboardOutline,
        binding: 'scene.copy',
      },
      {
        type: 'action',
        front: 'paste',
        help: 'menus.hints.paste',
        label: 'commands.scenePaste.title',
        action: 'level.paste',
        icon: mdiContentPaste,
        binding: 'scene.paste',
      },
      {
        type: 'action',
        refuses: needsSelection,
        front: 'duplicate',
        label: 'menus.items.duplicate',
        action: 'level.duplicate',
        icon: mdiContentCopy,
        binding: 'scene.duplicate',
      },
      // ADS's Edit menu, its title and glyph (`sceneNodeMenu.ts`); also what fires ⌘G.
      {
        type: 'action',
        refuses: needsSelection,
        requires: SCENE,
        label: 'commands.sceneGroup.title',
        action: 'level.group',
        icon: mdiFolderPlusOutline,
        binding: 'scene.group',
      },
      {
        type: 'action',
        refuses: needsGroup,
        requires: SCENE,
        label: 'commands.sceneUngroup.title',
        action: 'level.ungroup',
        icon: mdiFolderRemoveOutline,
        binding: 'scene.ungroup',
      },
      {
        type: 'action',
        refuses: needsAttachment,
        requires: SCENE,
        label: 'commands.sceneAttach.title',
        action: 'level.attach',
        icon: mdiLinkVariant,
        binding: 'scene.attach',
      },
      {
        type: 'action',
        refuses: needsSelection,
        requires: SCENE,
        label: 'commands.sceneSnapToFloor.title',
        action: 'viewport.snapToFloor',
        icon: mdiArrowCollapseDown,
        binding: 'scene.snapToFloor',
      },
      {
        type: 'action',
        refuses: needsSelection,
        requires: SCENE,
        label: 'commands.sceneSnapToView.title',
        action: 'viewport.snapToView',
        icon: mdiCameraMarkerOutline,
        binding: 'scene.snapToView',
      },
      {
        type: 'action',
        refuses: needsSelection,
        requires: SCENE,
        label: 'commands.sceneLockMovement.title',
        action: 'level.lockMovement',
        icon: mdiLockOutline,
        binding: 'scene.lockMovement',
      },
      {
        type: 'action',
        refuses: needsSelection,
        front: 'delete',
        help: 'menus.hints.delete',
        label: 'menus.items.delete',
        action: 'level.removeActors',
        icon: mdiTrashCanOutline,
        binding: 'scene.delete',
      },
      sep,
      {
        type: 'action',
        front: 'selectAll',
        help: 'menus.hints.selectAll',
        label: 'menus.items.selectAll',
        action: 'level.selectAll',
        icon: mdiSelectAll,
        binding: 'scene.selectAll',
      },
      // Selection by relation: the children, the descendants, the actors of the same kind.
      {
        type: 'action',
        refuses: needsChildren,
        requires: SCENE,
        label: 'commands.sceneSelectChildren.title',
        action: 'level.selectChildren',
        icon: mdiFileTreeOutline,
        binding: 'scene.selectChildren',
      },
      {
        type: 'action',
        refuses: needsChildren,
        requires: SCENE,
        label: 'commands.sceneSelectDescendants.title',
        action: 'level.selectChildren',
        input: { recursive: true },
        icon: mdiFileTree,
        binding: 'scene.selectDescendants',
      },
      {
        type: 'action',
        refuses: needsSelection,
        requires: SCENE,
        label: 'commands.sceneSelectSameKind.title',
        action: 'level.selectSameKind',
        icon: mdiSelectGroup,
        binding: 'scene.selectSameKind',
      },
      {
        type: 'action',
        refuses: nothingSelected,
        front: 'deselect',
        label: 'menus.items.deselect',
        action: 'level.deselect',
        icon: mdiSelectionOff,
        binding: 'scene.deselect',
      },
      // Find in Content Browser: from what is selected to the files it is made of.
      {
        type: 'action',
        requires: SCENE,
        label: 'commands.sceneFindInContentBrowser.title',
        action: 'content.findActorAssets',
        icon: mdiFolderSearchOutline,
        binding: 'scene.findInContentBrowser',
      },
      sep,
      {
        type: 'command',
        label: 'menus.items.projectSettings',
        command: 'projectSettings',
        icon: mdiCog,
        binding: 'app.settings',
      },
    ],
  },
  {
    id: 'actor',
    label: 'menus.actor',
    requires: SCENE,
    entries: [
      { type: 'heading', label: 'menus.items.shapes' },
      ...(['box', 'sphere', 'cylinder', 'cone', 'torus', 'plane', 'capsule'] satisfies Shape[]).map(
        (shape): MenuEntry => ({
          type: 'action',
          label: `details.shapes.${shape}`,
          action: 'level.addActor',
          input: { kind: 'mesh', shape },
          icon: SHAPE_ICONS[shape],
          help: 'menus.hints.shape',
        }),
      ),
      { type: 'heading', label: 'menus.items.lights' },
      ...LIGHT_LIST.map((light): MenuEntry => ({
        type: 'action',
        label: `details.lights.${light}`,
        action: 'level.addActor',
        input: { kind: 'light', light },
        icon: light === 'directional' ? mdiWeatherSunny : mdiLightbulbOnOutline,
        // What Place Actors says of the same actor, word for word.
        help: `place.descriptions.${light}`,
      })),
      { type: 'heading', label: 'menus.items.gameplay' },
      {
        type: 'action',
        label: 'details.kinds.playerStart',
        action: 'level.addActor',
        input: { kind: 'playerStart' },
        icon: mdiAccountOutline,
        help: 'place.descriptions.playerStart',
      },
      {
        type: 'action',
        label: 'details.kinds.trigger',
        action: 'level.addActor',
        input: { kind: 'trigger' },
        icon: mdiTarget,
        help: 'place.descriptions.trigger',
      },
      {
        type: 'action',
        label: 'details.kinds.camera',
        action: 'level.addActor',
        input: { kind: 'camera' },
        icon: mdiCameraOutline,
        help: 'place.descriptions.camera',
      },
      {
        type: 'action',
        label: 'details.kinds.group',
        action: 'level.addActor',
        input: { kind: 'group' },
        icon: mdiFileTreeOutline,
        help: 'place.descriptions.group',
      },
      { type: 'heading', label: 'menus.items.effects' },
      {
        type: 'action',
        label: 'details.kinds.particleEffect',
        action: 'level.addActor',
        input: { kind: 'particleEffect' },
        icon: mdiCreation,
        help: 'place.descriptions.particleEffect',
      },
      { type: 'heading', label: 'menus.items.audio' },
      {
        type: 'action',
        label: 'details.kinds.ambientSound',
        action: 'level.addActor',
        input: { kind: 'ambientSound' },
        icon: mdiSpeaker,
        help: 'place.descriptions.ambientSound',
      },
      {
        type: 'action',
        label: 'details.kinds.audioVolume',
        action: 'level.addActor',
        input: { kind: 'audioVolume' },
        icon: mdiSurroundSound,
        help: 'place.descriptions.audioVolume',
      },
    ],
  },
  {
    id: 'window',
    label: 'menus.window',
    entries: [
      // The panels every mode offers. A mode's own panel comes with its mode, so the Window menu
      // has no Landscape, which would be a second door to `editor.setMode`. One the tab in front
      // does not use is not listed (`entryShown`), as ADS's Window › Tools lists its workspace's.
      ...PANELS_ONCE.filter(id => !panelSpec(id).modes).map((id): MenuEntry => {
        const { title, icon, hint } = panelSpec(id)
        return { type: 'panel', label: title, panel: id, icon, help: hint }
      }),
      sep,
      {
        type: 'action',
        requires: SCENE,
        label: 'menus.items.frame',
        action: 'viewport.frame',
        icon: mdiCropFree,
        binding: 'scene.frame',
      },
      {
        type: 'toggle',
        requires: SCENE,
        label: 'commands.sceneFrameFollow.title',
        setting: 'following',
        icon: mdiCrosshairsGps,
        binding: 'scene.frameFollow',
      },
      {
        type: 'action',
        refuses: needsPilotTarget,
        requires: SCENE,
        label: 'commands.scenePilot.title',
        action: 'viewport.pilot',
        icon: mdiAirplane,
        binding: 'scene.pilot',
      },
      {
        type: 'toggle',
        requires: SCENE,
        label: 'commands.sceneProjection.title',
        setting: 'projection',
        icon: mdiPerspectiveLess,
        binding: 'scene.projection',
      },
      // The studio's three, beside framing: get to one thing, keep it alone, put the rest away.
      {
        type: 'action',
        refuses: needsIsolationTarget,
        requires: SCENE,
        label: 'commands.sceneIsolate.title',
        action: 'viewport.isolate',
        icon: mdiEyeCheckOutline,
        binding: 'scene.isolate',
      },
      {
        type: 'action',
        refuses: needsSelection,
        requires: SCENE,
        label: 'commands.sceneHide.title',
        action: 'viewport.hide',
        icon: mdiEyeOffOutline,
        binding: 'scene.hide',
      },
      {
        type: 'action',
        refuses: nothingHidden,
        requires: SCENE,
        label: 'commands.sceneShowAll.title',
        action: 'viewport.showAll',
        icon: mdiEyeOutline,
        binding: 'scene.showAll',
      },
      {
        type: 'action',
        requires: SCENE,
        label: 'menus.items.select',
        action: 'viewport.setTool',
        input: { mode: 'select' },
        icon: mdiCursorDefaultOutline,
        binding: 'scene.select',
      },
      {
        type: 'action',
        requires: SCENE,
        label: 'menus.items.translate',
        action: 'viewport.setTool',
        input: { mode: 'translate' },
        icon: mdiArrowAll,
        binding: 'scene.translate',
      },
      {
        type: 'action',
        requires: SCENE,
        label: 'menus.items.rotate',
        action: 'viewport.setTool',
        input: { mode: 'rotate' },
        icon: mdiAxisArrow,
        binding: 'scene.rotate',
      },
      {
        type: 'action',
        requires: SCENE,
        label: 'menus.items.scale',
        action: 'viewport.setTool',
        input: { mode: 'scale' },
        icon: mdiResize,
        binding: 'scene.scale',
      },
      {
        type: 'toggle',
        requires: SCENE,
        label: 'menus.items.localSpace',
        setting: 'local',
        icon: mdiAxisArrowLock,
        binding: 'scene.space',
      },
      {
        type: 'toggle',
        requires: SCENE,
        label: 'menus.items.snapping',
        setting: 'snapping',
        icon: mdiMagnet,
        binding: 'scene.snap',
      },
      {
        type: 'toggle',
        requires: SCENE,
        label: 'menus.items.realtimeAudio',
        setting: 'realtimeAudio',
        icon: mdiVolumeHigh,
        help: 'menus.items.realtimeAudioHint',
      },
      {
        type: 'toggle',
        requires: SCENE,
        label: 'menus.items.realtime',
        setting: 'realtime',
        icon: mdiMotionPlayOutline,
        help: 'menus.items.realtimeHint',
      },
      // The Show menu: the Game View, the immersive view, then what the view draws.
      {
        type: 'submenu',
        label: 'menus.items.show',
        requires: SCENE,
        icon: mdiEyeSettingsOutline,
        entries: [
          {
            type: 'toggle',
            label: 'commands.sceneGameView.title',
            setting: 'gameView',
            icon: mdiGamepadVariantOutline,
            binding: 'scene.gameView',
          },
          {
            type: 'toggle',
            label: 'commands.sceneImmersive.title',
            setting: 'immersive',
            icon: mdiFullscreen,
            binding: 'scene.immersive',
          },
          {
            type: 'toggle',
            label: 'commands.sceneMaximize.title',
            setting: 'maximized',
            icon: mdiArrowExpandAll,
            binding: 'scene.maximize',
          },
          {
            type: 'toggle',
            refuses: needsEditorView,
            label: 'menus.items.grid',
            setting: 'grid',
            icon: mdiGrid,
            binding: 'scene.grid',
          },
          {
            type: 'toggle',
            label: 'menus.items.stats',
            setting: 'stats',
            icon: mdiChartLine,
            binding: 'scene.stats',
          },
          ...SHOW_FLAGS.map((flag): MenuRowEntry => ({
            type: 'toggle',
            label: `menus.showFlags.${flag}`,
            setting: `show:${flag}`,
            refuses: GAME_VIEW_DROPS.has(flag) ? needsEditorView : undefined,
            icon: SHOW_FLAG_ICONS[flag],
            help: `menus.showFlags.${flag}Hint`,
          })),
        ],
      },
      // Bookmarks: placed and recalled by the digits, kept with the level.
      {
        type: 'submenu',
        label: 'menus.items.bookmarkSet',
        requires: SCENE,
        icon: mdiBookmarkPlusOutline,
        entries: BOOKMARK_DIGITS.map(digit => ({
          type: 'action',
          label: `commands.sceneBookmarkSet${digit}.title`,
          action: 'viewport.setBookmark',
          input: { slot: Number(digit) },
          icon: mdiBookmarkOutline,
          binding: `scene.bookmarkSet${digit}`,
        })),
      },
      {
        type: 'submenu',
        label: 'menus.items.bookmarkJump',
        requires: SCENE,
        icon: mdiBookmarkOutline,
        entries: [
          ...BOOKMARK_DIGITS.map((digit): MenuRowEntry => ({
            type: 'action',
            label: `commands.sceneBookmarkJump${digit}.title`,
            action: 'viewport.jumpToBookmark',
            input: { slot: Number(digit) },
            icon: mdiBookmarkOutline,
            binding: `scene.bookmarkJump${digit}`,
            refuses: () => bookmarkMissing(Number(digit)),
          })),
          {
            type: 'action',
            label: 'menus.items.bookmarkClear',
            action: 'viewport.clearBookmarks',
            icon: mdiBookmarkRemoveOutline,
            help: 'menus.items.bookmarkClearHint',
            refuses: () => bookmarkMissing(null),
          },
        ],
      },
      sep,
      {
        type: 'command',
        label: 'menus.items.resetLayout',
        command: 'resetLayout',
        binding: 'layout.reset',
      },
    ],
  },
  {
    id: 'tools',
    label: 'menus.tools',
    entries: [
      {
        type: 'action',
        label: 'menus.items.play',
        action: 'play.start',
        icon: mdiPlay,
        binding: 'scene.play',
      },
      {
        type: 'action',
        refuses: noGame,
        label: 'menus.items.stop',
        action: 'play.stop',
        icon: mdiStop,
        help: 'menus.hints.stop',
      },
      {
        type: 'action',
        label: 'menus.items.compileScripts',
        action: 'script.check',
        icon: mdiCheckAll,
        binding: 'script.check',
      },
      sep,
      {
        type: 'command',
        label: 'menus.items.mcpSetup',
        command: 'mcpSetup',
        icon: mdiRobotOutline,
        help: 'menus.hints.mcpSetup',
      },
      {
        type: 'command',
        label: 'menus.items.listActions',
        command: 'copyActions',
        icon: mdiContentCopy,
        help: 'menus.hints.listActions',
      },
    ],
  },
  {
    id: 'build',
    label: 'menus.build',
    entries: [
      {
        type: 'action',
        refuses: needsProject,
        label: 'menus.items.compileModel',
        action: 'compile.showWindow',
        icon: mdiCubeScan,
        help: 'menus.hints.compileModel',
      },
      {
        type: 'action',
        label: 'menus.items.compilerOptions',
        action: 'compile.showSettings',
        icon: mdiTune,
        help: 'menus.hints.compilerOptions',
      },
      sep,
      {
        type: 'action',
        label: 'menus.items.exportGame',
        action: 'export.game',
        input: { download: true },
        icon: mdiExport,
        binding: 'game.export',
      },
      {
        type: 'action',
        label: 'menus.items.exportGameToFolder',
        action: 'export.gameToFolder',
        icon: mdiFolderDownloadOutline,
        help: 'menus.hints.exportGameToFolder',
      },
      {
        type: 'action',
        label: 'menus.items.exportProject',
        action: 'project.exportZip',
        icon: mdiPackageVariantClosed,
        binding: 'project.export',
      },
    ],
  },
  {
    id: 'help',
    label: 'menus.help',
    entries: [
      {
        type: 'action',
        label: 'menus.items.learn',
        action: 'editor.help',
        input: { page: 'learn' },
        icon: mdiSchoolOutline,
        help: 'menus.hints.learn',
      },
      {
        type: 'action',
        label: 'menus.items.apiReference',
        action: 'editor.help',
        input: { page: 'api' },
        icon: mdiCodeBraces,
        help: 'menus.hints.apiReference',
      },
      {
        type: 'action',
        label: 'menus.items.examples',
        action: 'editor.help',
        input: { page: 'examples' },
        icon: mdiShapeOutline,
        help: 'menus.hints.examples',
      },
      {
        type: 'action',
        label: 'menus.items.sandbox',
        action: 'editor.help',
        input: { page: 'sandbox' },
        icon: mdiFlaskOutline,
        help: 'menus.hints.sandbox',
      },
      sep,
      {
        type: 'command',
        label: 'menus.items.shortcuts',
        command: 'shortcuts',
        icon: mdiKeyboardOutline,
        binding: 'app.shortcuts',
      },
      // Last, after its own rule, as in the studio's Help menu.
      sep,
      {
        type: 'command',
        label: 'menus.items.licences',
        command: 'licences',
        help: 'menus.hints.licences',
      },
    ],
  },
]
