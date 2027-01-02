import {
  mdiAccountOutline,
  mdiAirplane,
  mdiArrowAll,
  mdiArrowCollapseDown,
  mdiArrowExpandAll,
  mdiAxis,
  mdiAxisArrow,
  mdiAxisArrowLock,
  mdiBookmarkOutline,
  mdiBookmarkPlusOutline,
  mdiBookmarkRemoveOutline,
  mdiCallSplit,
  mdiCameraMarkerOutline,
  mdiCameraOutline,
  mdiChartLine,
  mdiCheckAll,
  mdiClipboardOutline,
  mdiCodeBraces,
  mdiCog,
  mdiContentCopy,
  mdiContentCut,
  mdiContentPaste,
  mdiContentSave,
  mdiContentSaveEdit,
  mdiCreation,
  mdiCropFree,
  mdiCrosshairsGps,
  mdiCubeOutline,
  mdiCursorDefaultOutline,
  mdiExport,
  mdiEyeCheckOutline,
  mdiEyeOffOutline,
  mdiEyeOutline,
  mdiEyeSettingsOutline,
  mdiFilePlusOutline,
  mdiFileTree,
  mdiFileTreeOutline,
  mdiFlaskOutline,
  mdiFolderDownloadOutline,
  mdiFolderMultiplePlusOutline,
  mdiFolderOpenOutline,
  mdiFolderPlusOutline,
  mdiFolderRemoveOutline,
  mdiFolderSearchOutline,
  mdiFullscreen,
  mdiGamepadVariantOutline,
  mdiGrid,
  mdiHistory,
  mdiImageFilterHdr,
  mdiImport,
  mdiInformationOutline,
  mdiKeyboardOutline,
  mdiLightbulbOnOutline,
  mdiLinkVariant,
  mdiLockOutline,
  mdiMagnet,
  mdiMotionPlayOutline,
  mdiPackageVariantClosed,
  mdiPerspectiveLess,
  mdiPlay,
  mdiPlus,
  mdiPuzzleOutline,
  mdiRedo,
  mdiResize,
  mdiRobotOutline,
  mdiSchoolOutline,
  mdiSelectAll,
  mdiSelectGroup,
  mdiSelectionDrag,
  mdiSelectionOff,
  mdiShapeOutline,
  mdiSpeaker,
  mdiStop,
  mdiSurroundSound,
  mdiTagOutline,
  mdiTarget,
  mdiTrashCanOutline,
  mdiUndo,
  mdiVectorSquare,
  mdiVolumeHigh,
  mdiWeatherFog,
  mdiWeatherSunny,
} from '@mdi/js'
import { KIND_ICON } from '@/features/content/kindStyle'
import {
  FILTER_MENU,
  IMAGE_EXPORT_MENU,
  IMAGE_MENU,
  IMAGE_VIEW_ROWS,
} from '@/features/image/imageMenus'
import { SHOW_FLAG_MODULES, SHOW_FLAGS, type ShowFlag } from '@/features/viewport/showFlags'
import { bookmarkMissing } from '@/features/viewport/bookmarkRows'
import {
  needsAttachment,
  needsChildren,
  needsEditorView,
  needsGroup,
  needsPart,
  needsIsolationTarget,
  needsPilotTarget,
  needsProject,
  needsSelection,
  noGame,
  nothingHidden,
  nothingSelected,
} from './menuRefusals'
import { CREATABLES, kindFacts, type CreatableKind } from '@/features/document/creatable'
import { KIND_ICONS } from '@/features/outliner/actorIcons'
import { moduleOn } from '@/engine/projectModules'
import { moduleOfKind } from '@/model/kindModules'
import type { ActorKind, LightType, Shape } from '@/model/level'
import { isSceneOnly } from '@/model/sequence'
import {
  BOOKMARK_DIGITS,
  commandHelpKey,
  commandTitleKey,
  type CommandId as KeyCommandId,
} from '@shared/domain/command'
import { FACE_SIZES } from '@shared/domain/skybox'
import { skyExportRefusal } from '@/features/skybox/skyboxDocuments'
import { useEditorStore } from '@/stores/editor'
import type { CommandId } from './commands'
import type { Followed, FrontVerb } from './frontVerbs'
import { isMaximized } from './maximize'
import {
  meets,
  PANELS_ONCE,
  panelRefusal,
  panelsStore,
  panelSpec,
  type PanelId,
  type PanelRequirement,
  type PanelState,
} from './panels'

/**
 * The menu bar, as data: the same entries feed the menus, the shortcuts and the command list.
 * An entry runs an action (agents reach the very same thing) or a command (a dialog first).
 * `binding` names the keyboard command it is the row of: its key is read from the active keymap
 * (`stores/bindings.ts`), never written here, and its name and explanation are the command's own.
 * `label` and `help` name and explain a row no command carries, or one that says it otherwise —
 * every row has a tooltip, as every row of the studio's menus has (`menus.test.ts`).
 * `requires` is the tab a row, a submenu or a whole menu acts on, as a panel's placement says it
 * (`panels.ts`): with another tab in front it is not shown, and its key does nothing — ADS's
 * `sceneEditItems`, empty outside a scene.
 */
type MenuRowFields = {
  icon?: string
  help?: string
  requires?: PanelRequirement
  /**
   * The engine module it is of (`projectModules.ts`): not shown, and its key doing nothing, while
   * the project switches it off.
   */
  module?: string
  /** Why this row cannot run now beyond what its action says: a bookmark slot left empty. */
  refuses?: () => string | null
  /**
   * The stores its refusal reads beyond the editor's, the project's and the level's, which an open
   * menu follows (`entryFollows`): a picture's rows wake once its pixels are read.
   */
  follows?: readonly Followed[]
}

/**
 * The switch a toggle row ticks and flips: what ticks it, the store that holds it — an open menu
 * ticks again when it changes, whoever changed it (an agent's call) — and the action that flips
 * it, `{ [field]: !checked() }`, or the matching one of `values` where the field names a state
 * rather than a switch. A row and its key reach the action log and the action's own refusals, as an
 * agent's call does.
 */
export type MenuToggle = {
  checked: () => boolean
  store: Followed
  action: string
  field: string
  values?: readonly [off: string, on: string]
}

type Editor = ReturnType<typeof useEditorStore.getState>

/** A switch of the editor's own store. */
const editorSwitch = (
  on: (state: Editor) => boolean,
  action: string,
  field: string,
  values?: MenuToggle['values'],
): MenuToggle => ({
  checked: () => on(useEditorStore.getState()),
  store: useEditorStore,
  action,
  field,
  values,
})

/** A row's name: its own `label`, or the title of the keyboard command it is the row of. */
type Named = { label: string; binding?: KeyCommandId } | { label?: string; binding: KeyCommandId }

export type MenuRowEntry = MenuRowFields &
  (
    | ({
        type: 'action'
        action: string
        input?: unknown
        /**
         * What the row does on any tab: that tab's own command (`frontVerbs.ts`), `action` being
         * the level's. Greyed, saying so, on a tab that has none.
         */
        front?: FrontVerb
        /**
         * A placement (`placementOf`): `action` is `level.addActor`, and on a Level Sequence's own
         * stage the row places the sequence's own actor instead. False for what only a scene holds
         * (`isSceneOnly`), greyed on a stage: a row of the Place menu says it through `placing`.
         */
        places?: boolean
      } & Named)
    | ({ type: 'command'; command: CommandId } & Named)
    /** A kind of document, made in the « Nouveau document » window opened on its section. */
    | ({ type: 'create'; kind: CreatableKind } & Named)
    | { type: 'panel'; panel: PanelId; label: string }
    | ({ type: 'toggle' } & MenuToggle & Named)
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
  /** The module every row of it is of, as a row's own (`MenuRowFields.module`). */
  module?: string
}

/**
 * File › Recent documents ▸: a submenu whose rows are the open project's documents opened last,
 * read from its files while the menu is open (`RecentDocumentsSubmenu`) — no table here can list
 * them. It runs no command of its own: it carries no row for the shortcuts.
 */
export type MenuRecentEntry = { type: 'recentDocuments'; label: string; icon: string }

export type MenuEntry =
  | MenuRowEntry
  | MenuSubmenuEntry
  | MenuRecentEntry
  | { type: 'separator' }
  | { type: 'heading'; label: string }

/** The show flags the Game View draws none of, so their switch waits on leaving it (`viewport.ts`). */
const GAME_VIEW_DROPS: ReadonlySet<ShowFlag> = new Set<ShowFlag>(['icons', 'volumes', 'bounds'])

/**
 * Every row a menu runs, its submenus' included, each carrying the tab its menu or submenu asks
 * for, and the module its submenu is of: the shortcuts and the tests read them all.
 */
export function menuRows(menu: MenuDef): MenuRowEntry[] {
  const within = (entry: MenuRowEntry, requires?: PanelRequirement): MenuRowEntry =>
    entry.requires || !requires ? entry : { ...entry, requires }
  const of = (entry: MenuRowEntry, module?: string): MenuRowEntry =>
    entry.module || !module ? entry : { ...entry, module }
  return menu.entries.flatMap(entry =>
    entry.type === 'submenu'
      ? entry.entries.map(row => of(within(row, entry.requires ?? menu.requires), entry.module))
      : entry.type === 'separator' || entry.type === 'heading' || entry.type === 'recentDocuments'
        ? []
        : [within(entry, menu.requires)],
  )
}

/** The key of a row's name: its own, or its keyboard command's title. */
export const entryLabelKey = (entry: MenuRowEntry): string =>
  entry.label ?? ('binding' in entry && entry.binding ? commandTitleKey(entry.binding) : '')

/** The key of what a row does, for its tooltip: its own, or its keyboard command's. */
export function entryHelpKey(entry: MenuRowEntry): string | undefined {
  if (entry.help) return entry.help
  return 'binding' in entry && entry.binding ? commandHelpKey(entry.binding) : undefined
}

export type MenuDef = {
  id: string
  label: string
  entries: MenuEntry[]
  requires?: PanelRequirement
}

/**
 * Whether a row is offered with this tab in front: what it asks for, its module left on, and for
 * a panel, a placement the tab meets — ADS's Window › Tools lists the tools of the workspace in
 * front, no other.
 */
export function entryShown(entry: MenuEntry, state: PanelState): boolean {
  // The recent documents' row stays without any, greyed inside, as a native File menu's does.
  if (entry.type === 'separator' || entry.type === 'heading' || entry.type === 'recentDocuments')
    return true
  if (!meets(entry.requires, state) || !moduleOn(state.modules, entry.module)) return false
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

/** What the level's own rows act on: the level, or a sequence's tab, its own view of it. */
const SCENE: PanelRequirement = 'levelDocument'

/**
 * A row of the Place menu: `level.addActor` of `input`, placed where the tab in front places
 * (`places`) — save what only a scene holds (`isSceneOnly`), greyed on a sequence's stage —, and
 * of the module its kind is of (`moduleOfKind`), gone while the project switches it off.
 */
const placing = (input: { kind: ActorKind } & Record<string, unknown>) => ({
  action: 'level.addActor',
  input,
  places: !isSceneOnly(input.kind),
  module: moduleOfKind(input.kind),
})

/** The Place menu's row of an actor of `kind`, named, drawn and said as Place Actors offers it. */
const placingKind = (kind: ActorKind): MenuEntry => ({
  type: 'action',
  label: `details.kinds.${kind}`,
  ...placing({ kind }),
  icon: KIND_ICONS[kind],
  help: `place.descriptions.${kind}`,
})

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
  axes: mdiAxis,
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
          module: kindFacts(kind).module,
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
      // After the rows that open, as File › Open Recent ▸ sits in a desktop editor's menu.
      { type: 'recentDocuments', label: 'documents.recentDocuments', icon: mdiHistory },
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
        // Every row of it the sky's: gone, keys and all, while the project switches it off.
        module: 'sky',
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
      IMAGE_EXPORT_MENU,
      {
        type: 'submenu',
        // Gone while the project switches the engine's glTF writer off.
        module: 'gltfExport',
        label: 'menus.items.exportScene',
        icon: mdiExport,
        entries: [
          {
            type: 'action',
            label: 'menus.items.exportSceneGlb',
            action: 'export.scene',
            input: { format: 'glb' },
            help: 'menus.hints.exportSceneGlb',
          },
          {
            type: 'action',
            label: 'menus.items.exportSceneGltf',
            action: 'export.scene',
            input: { format: 'gltf' },
            help: 'menus.hints.exportSceneGltf',
          },
        ],
      },
      sep,
      // Beside the project's own rows, in a short menu: at the foot of Edit it went unseen.
      {
        type: 'command',
        command: 'projectSettings',
        icon: mdiCog,
        binding: 'app.settings',
      },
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
        front: 'undo',
        help: 'menus.hints.undo',
        label: 'menus.items.undo',
        action: 'level.undo',
        icon: mdiUndo,
        binding: 'scene.undo',
      },
      {
        type: 'action',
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
        action: 'level.cut',
        icon: mdiContentCut,
        binding: 'scene.cut',
      },
      {
        type: 'action',
        refuses: needsSelection,
        front: 'copy',
        help: 'menus.hints.copy',
        action: 'level.copy',
        icon: mdiClipboardOutline,
        binding: 'scene.copy',
      },
      {
        type: 'action',
        front: 'paste',
        help: 'menus.hints.paste',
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
      // ADS's Edit menu, its title and glyph (`sceneNodeMenu.ts`); also what fires ⌘G — on the
      // level's actors, or on the selected layers of a picture.
      {
        type: 'action',
        refuses: needsSelection,
        front: 'group',
        help: 'menus.hints.group',
        action: 'level.group',
        icon: mdiFolderPlusOutline,
        binding: 'scene.group',
      },
      {
        type: 'action',
        refuses: needsGroup,
        front: 'ungroup',
        help: 'menus.hints.ungroup',
        action: 'level.ungroup',
        icon: mdiFolderRemoveOutline,
        binding: 'scene.ungroup',
      },
      {
        type: 'action',
        refuses: needsPart,
        requires: SCENE,
        label: 'menus.items.separate',
        help: 'menus.hints.separate',
        action: 'level.separate',
        icon: mdiCallSplit,
      },
      {
        type: 'action',
        refuses: needsAttachment,
        requires: SCENE,
        action: 'level.attach',
        icon: mdiLinkVariant,
        binding: 'scene.attach',
      },
      {
        type: 'action',
        refuses: needsSelection,
        requires: SCENE,
        action: 'viewport.snapToFloor',
        icon: mdiArrowCollapseDown,
        binding: 'scene.snapToFloor',
      },
      {
        type: 'action',
        refuses: needsSelection,
        requires: SCENE,
        action: 'viewport.snapToView',
        icon: mdiCameraMarkerOutline,
        binding: 'scene.snapToView',
      },
      {
        type: 'action',
        refuses: needsSelection,
        requires: SCENE,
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
        action: 'level.selectChildren',
        icon: mdiFileTreeOutline,
        binding: 'scene.selectChildren',
      },
      {
        type: 'action',
        refuses: needsChildren,
        requires: SCENE,
        action: 'level.selectChildren',
        input: { recursive: true },
        icon: mdiFileTree,
        binding: 'scene.selectDescendants',
      },
      {
        type: 'action',
        refuses: needsSelection,
        requires: SCENE,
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
        action: 'content.findActorAssets',
        icon: mdiFolderSearchOutline,
        binding: 'scene.findInContentBrowser',
      },
      sep,
      // At the foot of Edit, after the rows that edit, where an editor keeps the window that
      // switches its whole features on or off for the project.
      {
        type: 'command',
        refuses: needsProject,
        label: 'menus.items.modules',
        help: 'menus.hints.modules',
        command: 'modules',
        icon: mdiPuzzleOutline,
      },
    ],
  },
  // A picture's tools and operations, and its filters, while one is in front.
  IMAGE_MENU,
  FILTER_MENU,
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
          ...placing({ kind: 'mesh', shape }),
          icon: SHAPE_ICONS[shape],
          help: 'menus.hints.shape',
        }),
      ),
      { type: 'heading', label: 'menus.items.lights' },
      ...LIGHT_LIST.map((light): MenuEntry => ({
        type: 'action',
        label: `details.lights.${light}`,
        ...placing({ kind: 'light', light }),
        icon: light === 'directional' ? mdiWeatherSunny : mdiLightbulbOnOutline,
        // What Place Actors says of the same actor, word for word.
        help: `place.descriptions.${light}`,
      })),
      { type: 'heading', label: 'menus.items.gameplay' },
      {
        type: 'action',
        label: 'details.kinds.playerStart',
        ...placing({ kind: 'playerStart' }),
        icon: mdiAccountOutline,
        help: 'place.descriptions.playerStart',
      },
      {
        type: 'action',
        label: 'details.kinds.trigger',
        ...placing({ kind: 'trigger' }),
        icon: mdiTarget,
        help: 'place.descriptions.trigger',
      },
      {
        type: 'action',
        label: 'details.kinds.camera',
        ...placing({ kind: 'camera' }),
        icon: mdiCameraOutline,
        help: 'place.descriptions.camera',
      },
      {
        type: 'action',
        label: 'details.kinds.group',
        ...placing({ kind: 'group' }),
        icon: mdiFileTreeOutline,
        help: 'place.descriptions.group',
      },
      { type: 'heading', label: 'menus.items.effects' },
      {
        type: 'action',
        label: 'details.kinds.particleEffect',
        ...placing({ kind: 'particleEffect' }),
        icon: mdiCreation,
        help: 'place.descriptions.particleEffect',
      },
      placingKind('fogSphere'),
      placingKind('planarReflection'),
      placingKind('cubeCapture'),
      placingKind('water'),
      placingKind('waterExclusion'),
      { type: 'heading', label: 'menus.items.audio' },
      {
        type: 'action',
        label: 'details.kinds.ambientSound',
        ...placing({ kind: 'ambientSound' }),
        icon: mdiSpeaker,
        help: 'place.descriptions.ambientSound',
      },
      {
        type: 'action',
        label: 'details.kinds.audioVolume',
        ...placing({ kind: 'audioVolume' }),
        icon: mdiSurroundSound,
        help: 'place.descriptions.audioVolume',
      },
      { type: 'heading', label: 'menus.items.cinematic' },
      placingKind('sequencePlayer'),
      placingKind('cameraRail'),
      placingKind('cameraCrane'),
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
      // A picture's zoom and what its tab shows over it, where the level keeps its view.
      ...IMAGE_VIEW_ROWS,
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
        ...editorSwitch(state => state.following, 'viewport.follow', 'on'),
        icon: mdiCrosshairsGps,
        binding: 'scene.frameFollow',
      },
      {
        type: 'action',
        refuses: needsPilotTarget,
        requires: SCENE,
        action: 'viewport.pilot',
        icon: mdiAirplane,
        binding: 'scene.pilot',
      },
      {
        type: 'toggle',
        requires: SCENE,
        ...editorSwitch(
          state => state.projection === 'orthographic',
          'viewport.setProjection',
          'projection',
          ['perspective', 'orthographic'],
        ),
        icon: mdiPerspectiveLess,
        binding: 'scene.projection',
      },
      // The studio's three, beside framing: get to one thing, keep it alone, put the rest away.
      {
        type: 'action',
        refuses: needsIsolationTarget,
        requires: SCENE,
        action: 'viewport.isolate',
        icon: mdiEyeCheckOutline,
        binding: 'scene.isolate',
      },
      {
        type: 'action',
        refuses: needsSelection,
        requires: SCENE,
        action: 'viewport.hide',
        icon: mdiEyeOffOutline,
        binding: 'scene.hide',
      },
      {
        type: 'action',
        refuses: nothingHidden,
        requires: SCENE,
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
        ...editorSwitch(state => state.gizmoSpace === 'local', 'viewport.setTool', 'space', [
          'world',
          'local',
        ]),
        icon: mdiAxisArrowLock,
        binding: 'scene.space',
      },
      {
        type: 'toggle',
        requires: SCENE,
        label: 'menus.items.snapping',
        ...editorSwitch(state => state.snapping, 'viewport.setTool', 'snapping'),
        icon: mdiMagnet,
        binding: 'scene.snap',
      },
      {
        type: 'toggle',
        requires: SCENE,
        label: 'menus.items.realtimeAudio',
        ...editorSwitch(state => state.realtimeAudio, 'sound.setRealtime', 'on'),
        icon: mdiVolumeHigh,
        help: 'menus.items.realtimeAudioHint',
        // The scene heard in the view: no dead switch while the audio is off.
        module: 'audio',
      },
      {
        type: 'toggle',
        requires: SCENE,
        label: 'menus.items.realtime',
        ...editorSwitch(state => state.realtime, 'viewport.setRealtime', 'on'),
        icon: mdiMotionPlayOutline,
        help: 'menus.items.realtimeHint',
        // The models' animations played live: no dead switch while the animation is off.
        module: 'animation',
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
            ...editorSwitch(state => state.gameView, 'viewport.setGameView', 'on'),
            icon: mdiGamepadVariantOutline,
            binding: 'scene.gameView',
          },
          {
            type: 'toggle',
            ...editorSwitch(state => state.immersive, 'viewport.setImmersive', 'on'),
            icon: mdiFullscreen,
            binding: 'scene.immersive',
          },
          {
            type: 'toggle',
            // The dock's own state, not the editor's.
            checked: isMaximized,
            store: panelsStore,
            action: 'viewport.setMaximized',
            field: 'on',
            icon: mdiArrowExpandAll,
            binding: 'scene.maximize',
          },
          {
            type: 'toggle',
            refuses: needsEditorView,
            label: 'menus.items.grid',
            ...editorSwitch(state => state.gridVisible, 'viewport.setTool', 'grid'),
            icon: mdiGrid,
            binding: 'scene.grid',
          },
          {
            type: 'toggle',
            label: 'menus.items.stats',
            // The stats module's own overlay: no dead switch while the project switches it off.
            module: 'stats',
            ...editorSwitch(state => state.engineStats, 'engine.debug', 'stats'),
            icon: mdiChartLine,
            binding: 'scene.stats',
          },
          ...SHOW_FLAGS.map((flag): MenuRowEntry => ({
            type: 'toggle',
            label: `menus.showFlags.${flag}`,
            module: SHOW_FLAG_MODULES[flag],
            ...editorSwitch(state => state.showFlags[flag], 'viewport.setShowFlags', flag),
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
      // Nothing to build by hand: models compile on their own, and saving a scene builds its HLOD.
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
