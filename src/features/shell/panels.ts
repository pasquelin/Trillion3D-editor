import {
  arrangedRegistry,
  browserStorage,
  createPanelsStore,
  DEFAULT_VIEW,
  shownIn,
  specOf,
  type LayoutStorage,
  type OpenByZone,
  type PanelsState,
  type SizesByZone,
  type Zone as ChassisZone,
} from '@pasquelin/panels'
import { useMemo } from 'react'
import { z } from 'zod'
import {
  mdiAlertCircleOutline,
  mdiBookshelf,
  mdiChartBoxOutline,
  mdiCreationOutline,
  mdiHistory,
  mdiFileTreeOutline,
  mdiFolderMultipleOutline,
  mdiFormatText,
  mdiGamepadVariantOutline,
  mdiLayersOutline,
  mdiMovieEditOutline,
  mdiPaletteOutline,
  mdiShapePlusOutline,
  mdiSpeedometer,
  mdiSphere,
  mdiSprout,
  mdiTerrain,
  mdiTextBoxOutline,
  mdiTuneVariant,
  mdiRun,
} from '@mdi/js'
import { currentNames } from '@shared/legacyNames'
import { parsedJson } from '@shared/text'
import { act } from '@/core/actions/registry'
import { projectModules, useProjectModules } from '@/engine/openProjectModules'
import { moduleOn, moduleSaid, type ModuleTag, type ProjectModules } from '@/engine/projectModules'
import { PICTURE_KINDS } from '@/features/image/pictureKinds'
import { moduleOffSaid } from '@/features/modules/moduleOff'
import { FOLIAGE_MODE } from '@/model/foliageModule'
import { isPaintedPicture } from '@/model/project'
import { materialDocuments } from '@/features/material/materialDocuments'
import { settledWithin } from '@/helpers/settledWithin'
import { useEditorStore, type EditorMode } from '@/stores/editor'
import {
  documentIdParts,
  sequenceTabSeen,
  useFrontDocument,
  useSequenceTabSeen,
  type DocumentKind,
} from './documents'
import {
  editorHeld,
  followEditorHeld,
  heldHintKey,
  useEditorHeld,
  type EditorHeld,
} from './editorHeld'
import { followSceneComing, sceneComing, useSceneComing } from './sceneComing'

/** The tool panels round the centre, the level editor's layout in the studio's chassis. */
const PanelIdSchema = z.enum([
  'outliner',
  'place',
  'generator',
  'landscape',
  'foliage',
  'motions',
  'details',
  'quality',
  'gameMode',
  'sequenceEditor',
  'content',
  'library',
  'log',
  'problems',
  'history',
  'preview',
  'palette',
  'stats',
  'layers',
  'text',
])
export const PANEL_IDS = PanelIdSchema.options
export type PanelId = z.infer<typeof PanelIdSchema>

/**
 * What the tab in front must be for a placement to be offered — ADS's `ToolPlacement.requires`.
 * Absent rather than greyed: its rail icon goes, and the half it held falls back.
 * - `levelDocument`: the level, a sequence's view of it, or a model open as a scene — what the
 *   scene editor's own panels act on. No tab at all reads as the level: the editor opens on it.
 * - `sceneDocument`: the level or one of its sequences, never a model: what only a scene holds —
 *   its terrain, its foliage, how its image is rendered.
 * - `outlinedDocument`: what the Outliner lists, a level (a model open as one) or an interface
 *   (`OutlinerPanel`).
 * - `detailedDocument`: what the column's Details reads, a level's actor (a model's part, bone or
 *   motion) or an interface's element. A code, picture, sound, control map or animation graph tab has nothing
 *   there: Details would read out the scene's selected actor, which says nothing of that file.
 * - `materialGraph`: a material or a function, whose graph fills the centre.
 * - `materialInstance`: a material instance, whose centre is its preview.
 * - `dataTable`: a data table, whose centre is its rows.
 * - `skybox`: a sky, whose centre is the sky itself.
 * - `openDocument`: any tab. With none, the centre is the template library (the start screen),
 *   which the band's Library would show a second time.
 * - `pictureDocument`: a picture the image editor paints on, whose centre is its canvas.
 * - `sequenceDocument`: a sequence's tab on screen, beside the tab in front or as it: what the
 *   Sequence editor below works on.
 */
export type PanelRequirement =
  | 'openDocument'
  | 'levelDocument'
  | 'sceneDocument'
  | 'outlinedDocument'
  | 'detailedDocument'
  | 'materialGraph'
  | 'materialInstance'
  | 'particleSystem'
  | 'ragdollAsset'
  | 'dataTable'
  | 'skybox'
  | 'pictureDocument'
  | 'sequenceDocument'

/** The chassis' zones but its top strip, which no panel is declared in. */
type Zone = Exclude<ChassisZone, 'top'>

/** Where a panel is declared for some tabs — ADS's `ToolPlacement`, bare: what it is is `PANELS`'. */
type PanelPlacement = {
  id: PanelId
  zone: Zone
  slot: 'primary' | 'secondary'
  /** What the tab in front must be for this placement to be offered; absent, any. */
  requires?: PanelRequirement
  /**
   * The engine module it is of (`projectModules.ts`): not offered while the project switches it
   * off, so a panel shown there goes as a tab that does not offer it makes it go.
   */
  module?: ModuleTag
}

/**
 * A placement as the chassis is told it, with the width its zone opens at in the view of the tab
 * in front (`OPENS_BY_VIEW`) — `@pasquelin/panels`' `opens`.
 */
type OfferedPanel = PanelPlacement & { opens?: number }

/**
 * A panel as the menus and the rail name it: its glyph, its i18n title and hint (what showing it
 * gives) read off its id, and the modes that bring it — absent, every mode. Outside them it is not
 * declared at all: its rail icon goes, and the half it held falls back (`@pasquelin/panels`).
 */
type PanelFacts = { icon: string; title: string; hint: string; modes?: readonly EditorMode[] }

/**
 * What each panel is, once whatever its placements: its glyph and the modes that bring it — ADS's
 * `ICONS` by tool id, kept apart from its placements. Its title and hint are read off its id.
 */
const PANELS: Record<PanelId, { icon: string; modes?: readonly EditorMode[] }> = {
  place: { icon: mdiShapePlusOutline },
  landscape: { icon: mdiTerrain, modes: ['landscape'] },
  foliage: { icon: mdiSprout, modes: ['foliage'] },
  motions: { icon: mdiRun, modes: ['animation'] },
  preview: { icon: mdiSphere },
  details: { icon: mdiTuneVariant },
  generator: { icon: mdiCreationOutline },
  outliner: { icon: mdiFileTreeOutline },
  palette: { icon: mdiPaletteOutline },
  quality: { icon: mdiSpeedometer },
  gameMode: { icon: mdiGamepadVariantOutline },
  sequenceEditor: { icon: mdiMovieEditOutline },
  stats: { icon: mdiChartBoxOutline },
  content: { icon: mdiFolderMultipleOutline },
  library: { icon: mdiBookshelf },
  log: { icon: mdiTextBoxOutline },
  problems: { icon: mdiAlertCircleOutline },
  history: { icon: mdiHistory },
  layers: { icon: mdiLayersOutline },
  text: { icon: mdiFormatText },
}

/**
 * The level editor: Outliner over Details on the right (the scene's own settings in Details),
 * Place Actors on the left, the Content Browser and Output Log below. A tab is offered the panels
 * its file uses and no other (`requires`): the material editor puts its preview over Details on
 * the left, its node palette on the right and its statistics in the band; a script or a picture
 * has neither column, and the centre takes the room. The rail keeps what every tab can ask for,
 * Génération among them.
 *
 * A panel may be placed TWICE, as ADS's tools are, for documents that want it elsewhere: the
 * first placement the tab in front meets is the one declared (`panelsOffered`).
 */
const PANEL_PLACEMENTS: readonly PanelPlacement[] = [
  {
    id: 'place',
    zone: 'left',
    slot: 'primary',
    requires: 'levelDocument',
  },
  // Landscape mode's tools, where a mode's panel goes: in Place Actors' place. The terrain's.
  {
    id: 'landscape',
    zone: 'left',
    slot: 'primary',
    requires: 'sceneDocument',
    module: 'terrain',
  },
  // Foliage mode's palette and brush, in Place Actors' place too. The foliage's, and the terrain's
  // for its grass: offered while either is on.
  {
    id: 'foliage',
    zone: 'left',
    slot: 'primary',
    requires: 'sceneDocument',
    module: FOLIAGE_MODE,
  },
  // A model's Animation mode: the motions it can play, in Place Actors' place. The animation's.
  {
    id: 'motions',
    zone: 'left',
    slot: 'primary',
    requires: 'levelDocument',
    module: 'animation',
  },
  // The material in front, lit on its shape, in the corner the level gives Place Actors: the
  // centre is the graph's. Not an instance's, whose centre is this preview already.
  {
    id: 'preview',
    zone: 'left',
    slot: 'primary',
    requires: 'materialGraph',
  },
  // Details under the preview, the material read and set beside what it looks like.
  {
    id: 'details',
    zone: 'left',
    slot: 'secondary',
    requires: 'materialGraph',
  },
  // An instance's: the column whole, its preview being the centre.
  {
    id: 'details',
    zone: 'left',
    slot: 'primary',
    requires: 'materialInstance',
  },
  // A particle system's: the column whole, its emitters and their stacks; the preview is the centre.
  {
    id: 'details',
    zone: 'right',
    slot: 'primary',
    requires: 'particleSystem',
    module: 'particles',
  },
  // A ragdoll asset's: the column whole, its parts and the picked one's body and joint.
  {
    id: 'details',
    zone: 'right',
    slot: 'primary',
    requires: 'ragdollAsset',
    module: 'physics',
  },
  // A data table's: the column whole, the picked row and the columns; the rows are the centre.
  {
    id: 'details',
    zone: 'right',
    slot: 'primary',
    requires: 'dataTable',
  },
  // A sky's, as ADS's inspector face: its projection, its source, its sun, its grading.
  {
    id: 'details',
    zone: 'right',
    slot: 'primary',
    requires: 'skybox',
    module: 'sky',
  },
  // AI Desktop Studio's generator, on every tab's rail as in every ADS space: in the left half,
  // after each view's own panel there, so a material still opens on its preview, and opened by a
  // click: no view opens on it (`OPEN_BY_VIEW`). Its family follows the tab in front
  // (`documentFamily.ts`).
  {
    id: 'generator',
    zone: 'left',
    slot: 'primary',
  },
  {
    id: 'outliner',
    zone: 'right',
    slot: 'primary',
    requires: 'outlinedDocument',
  },
  // The nodes a graph can hold, by family, to drag onto it: where the level lists its actors.
  {
    id: 'palette',
    zone: 'right',
    slot: 'primary',
    requires: 'materialGraph',
  },
  {
    id: 'details',
    zone: 'right',
    slot: 'secondary',
    requires: 'detailedDocument',
  },
  // A picture's stack where the level lists its actors, the picture and the armed layer read and
  // set under it, as the level's Details are under its Outliner.
  {
    id: 'layers',
    zone: 'right',
    slot: 'primary',
    requires: 'pictureDocument',
  },
  {
    id: 'details',
    zone: 'right',
    slot: 'secondary',
    requires: 'pictureDocument',
  },
  // How a caption is set, beside Details: brought up when the text tool or a caption is armed.
  {
    id: 'text',
    zone: 'right',
    slot: 'secondary',
    requires: 'pictureDocument',
  },
  // Render Quality, the engine's scalability settings, by Details: closed until asked for.
  {
    id: 'quality',
    zone: 'right',
    slot: 'secondary',
    requires: 'sceneDocument',
  },
  // The game mode — the scenes the game and the editor open on, what the project and the open
  // scene play with — by Details, as Render Quality: closed until asked for.
  {
    id: 'gameMode',
    zone: 'right',
    slot: 'secondary',
    requires: 'sceneDocument',
  },
  // What the graph costs and what the engine refuses in it, across the band like every list read
  // a row at a time, beside the Content Browser rather than taking turns with it.
  {
    id: 'stats',
    zone: 'bottomRight',
    slot: 'primary',
    requires: 'materialGraph',
  },
  // The Sequence editor, the tracks of the sequence whose tab is on screen, across the band where
  // the files are: its view is the tab, its timeline the band. The animation's: a sequence is.
  {
    id: 'sequenceEditor',
    zone: 'bottomLeft',
    slot: 'primary',
    requires: 'sequenceDocument',
    module: 'animation',
  },
  {
    id: 'content',
    zone: 'bottomLeft',
    slot: 'primary',
  },
  // Every starting point of every kind, beside the files they become. Not on the start screen,
  // whose centre is that library already.
  {
    id: 'library',
    zone: 'bottomLeft',
    slot: 'primary',
    requires: 'openDocument',
  },
  // What the editor says, on the band's right, beside the files on its left rather than taking
  // turns with them.
  {
    id: 'log',
    zone: 'bottomRight',
    slot: 'primary',
  },
  // ADS's dock tool: what the compiler and the type worker say about the scripts, beside the
  // Output Log — the band a list read one row at a time across a whole width belongs to.
  {
    id: 'problems',
    zone: 'bottomRight',
    slot: 'primary',
  },
  // Undo History (Edit › Undo History), closed until asked for: a list of steps read
  // one line at a time, the band the Output Log and Problems share.
  {
    id: 'history',
    zone: 'bottomRight',
    slot: 'primary',
  },
]

/** One chassis store, held outside React so menus, shortcuts and agents can drive the panels. */
export const panelsStore = createPanelsStore<PanelId>()

/** A panel's i18n keys, derived from its id as ADS's `toolTitleKey` does. */
const titleKey = (id: PanelId): string => `panels.${id}`
const hintKey = (id: PanelId): string => `menus.hints.panels.${id}`

export const panelSpec = (id: PanelId): PanelFacts => ({
  ...PANELS[id],
  title: titleKey(id),
  hint: hintKey(id),
})

/** What the panels are offered against — ADS's `ToolState`, answered from the stores. */
export type PanelState = {
  /** The kind of the tab in front; null with none. */
  documentKind: DocumentKind | null
  /** What the material file in front is, once read; null for any other tab, or one being read. */
  materialType: 'material' | 'instance' | 'function' | null
  /** Whether the tab in front is a picture the image editor paints on (not a film, not a KTX2). */
  picture?: boolean
  /** Whether a sequence's tab is on screen, the tab in front or beside it (`sequenceTabSeen`). */
  sequence?: boolean
  /** The open project's modules switched off (`projectModules.ts`); absent, every one on. */
  modules?: ProjectModules
  /**
   * Why the editor holds its work back, loading or with no project (`editorHeld`): read as no tab
   * in front, every panel closed (`HELD_VIEW`, `NO_PROJECT_VIEW`) and none shown on demand
   * (`panelRefusal`) — what the editor says aside, with no project (`NO_PROJECT_PANELS`).
   */
  held?: EditorHeld
}

type MaterialType = PanelState['materialType']

/** The tab `frontId` names as the panels read it, a material's type told by `typeOf`. */
function panelStateFrom(
  frontId: string | null,
  typeOf: (path: string) => MaterialType,
  sequence: boolean,
  modules: ProjectModules,
  held: EditorHeld,
): PanelState {
  const front = documentIdParts(frontId)
  const path = front?.kind === 'material' ? front.path : null
  const picture = front?.kind === 'image' && front.path !== null && isPaintedPicture(front.path)
  return {
    documentKind: front?.kind ?? null,
    materialType: path ? typeOf(path) : null,
    picture,
    sequence,
    modules,
    held,
  }
}

/** What the material file `path` is, once read. */
const materialTypeOf = (path: string): MaterialType =>
  materialDocuments.entryOf(path)?.value.type ?? null

/**
 * The tab in front — the level's while one is on its way to an empty centre (`sceneComing`):
 * the start screen's panels are for the start screen only, not for the blink before a scene.
 * None while the editor is held (`editorHeld`): the rails it loads with are those it shows with
 * no project, so nothing moves as the one gives way to the other.
 */
const frontOf = (id: string | null, coming: boolean, held: boolean): string | null =>
  held ? null : (id ?? (coming ? 'level' : null))

/** The tab in front, as the panels read it — ADS's `toolStateOf`. */
export const panelStateOf = (): PanelState => {
  const held = editorHeld()
  return panelStateFrom(
    frontOf(useFrontDocument.getState().id, sceneComing(), held !== null),
    materialTypeOf,
    sequenceTabSeen(),
    projectModules(),
    held,
  )
}

/** `panelStateOf`, followed: each tab brought forward keeps its own. */
export function usePanelState(): PanelState {
  const held = useEditorHeld()
  const front = frontOf(
    useFrontDocument(state => state.id),
    useSceneComing(),
    held !== null,
  )
  const parts = documentIdParts(front)
  const path = parts?.kind === 'material' ? parts.path : null
  // Read through the store, so a material read after it came forward redraws what reads this.
  const materialType = materialDocuments.useEntries(() => (path ? materialTypeOf(path) : null))
  const sequence = useSequenceTabSeen()
  const modules = useProjectModules()
  return useMemo(
    () => panelStateFrom(front, () => materialType, sequence, modules, held),
    [front, materialType, sequence, modules, held],
  )
}

/** Whether the tab in front holds what a placement (or a menu row) asks for — ADS's `meets`. */
export function meets(requires: PanelRequirement | undefined, state: PanelState): boolean {
  // The start screen (`sceneComing` reads a scene on its way as its tab): no document, so only
  // the panels that ask for none — the files, what the editor says, the generator.
  const kind = state.documentKind
  if (kind === null) return requires === undefined
  if (requires === 'openDocument') return true
  // A model open as a scene, and an avatar, are worked in the scene editor, with the scene's own
  // panels — those of a scene's world aside: neither has one of its own.
  const piece = kind === 'model' || kind === 'avatar'
  const level = kind === 'level' || kind === 'levelSequence' || piece
  if (requires === 'levelDocument') return level
  if (requires === 'sceneDocument') return level && !piece
  if (requires === 'outlinedDocument') return level || kind === 'gui'
  if (requires === 'detailedDocument') return level || kind === 'gui'
  // A material still being read counts as one with a graph, the commonest: an instance's panels
  // then go once it is read, rather than every material's arriving late.
  const instance = state.materialType === 'instance'
  if (requires === 'materialGraph') return kind === 'material' && !instance
  if (requires === 'materialInstance') return kind === 'material' && instance
  if (requires === 'particleSystem') return kind === 'particleSystem'
  if (requires === 'ragdollAsset') return kind === 'ragdollAsset'
  if (requires === 'dataTable') return kind === 'dataTable'
  if (requires === 'skybox') return kind === 'skybox'
  if (requires === 'pictureDocument') return state.picture === true
  if (requires === 'sequenceDocument') return state.sequence === true
  return true
}

const offeredIn = (spec: PanelPlacement, mode: EditorMode): boolean =>
  PANELS[spec.id].modes?.includes(mode) ?? true

/** Whether the tab in front offers a placement: what it asks for, and its module left on. */
const offered = (spec: PanelPlacement, state: PanelState): boolean =>
  meets(spec.requires, state) && moduleOn(state.modules, spec.module)

const firstOfEach = (specs: readonly PanelPlacement[]): readonly PanelPlacement[] =>
  specs.filter((spec, at) => specs.findIndex(one => one.id === spec.id) === at)

/**
 * What the rail offers in a mode with this tab in front, in declaration order — the order the
 * rail stacks them in and a half falls back through. A panel placed twice takes the first
 * placement the tab meets. The chassis is only told about these, each with its zone's width in
 * the tab's view.
 */
export function panelsOffered(mode: EditorMode, state: PanelState): readonly OfferedPanel[] {
  const opens = OPENS_BY_VIEW[documentView(state)] ?? {}
  return firstOfEach(
    PANEL_PLACEMENTS.filter(spec => offeredIn(spec, mode) && offered(spec, state)),
  ).map(spec => ({ ...spec, opens: opens[spec.zone] }))
}

/** Every panel once, in the order of its first placement: what the Window menu lists. */
export const PANELS_ONCE: readonly PanelId[] = firstOfEach(PANEL_PLACEMENTS).map(spec => spec.id)

/**
 * What keeps a panel off with this tab in front, as an agent asking for it is told — the module the
 * project switched off that the tab's placement is of, else every tab that brings it —, or null
 * when one of its placements is offered.
 */
export function panelRefusal(id: PanelId, state: PanelState = panelStateOf()): string | null {
  if (state.held === 'starting') return STARTING_REFUSAL
  if (state.held && !NO_PROJECT_PANELS.includes(id)) return NO_PROJECT_REFUSAL
  const placements = PANEL_PLACEMENTS.filter(spec => spec.id === id)
  if (placements.some(spec => offered(spec, state))) return null
  const off = placements.find(spec => meets(spec.requires, state))?.module
  if (off !== undefined) return `The ${id} panel of this tab: ${moduleOffSaid(moduleSaid(off))}`
  const words = placements.flatMap(spec => (spec.requires ? [REFUSAL_WORDS[spec.requires]] : []))
  return `The ${id} panel is offered while ${[...new Set(words)].join(' or ')} is the tab in front: editor.showDocument brings it forward`
}

/**
 * What opens with no project: what the editor says. Why the last project did not reopen is written
 * in the Output Log (`main.tsx`), and must be read there.
 */
const NO_PROJECT_PANELS: readonly PanelId[] = ['log', 'problems']

/** Why no panel is shown while the editor loads, as an agent asking is told. */
const STARTING_REFUSAL =
  'No panel opens while the editor is loading: editor.state says when it is done'

/** Why a panel is not shown with no project (`editorHeld`), as an agent asking is told. */
const NO_PROJECT_REFUSAL = `Only ${NO_PROJECT_PANELS.join(' and ')} open while no project is open: project.create or project.open first`

/**
 * The i18n key of what the control that opens `id` says while the editor holds it back, or null
 * when it opens: `heldHintKey`, what the editor says aside with no project (`NO_PROJECT_PANELS`).
 */
export const panelHeldHintKey = (id: PanelId | undefined, held: EditorHeld): string | null =>
  held === 'noProject' && id !== undefined && NO_PROJECT_PANELS.includes(id)
    ? null
    : heldHintKey(held)

/**
 * What a panel waits for, as an agent asking for it is told. Written here rather than read from the
 * English bundle: that one is fetched when an agent first asks (`englishReady`), after
 * `editor.showPanel`'s description is built, and a refusal is said at once.
 */
const REFUSAL_WORDS: Record<PanelRequirement, string> = {
  openDocument: 'any document',
  levelDocument: 'the level (or one of its sequences), or a model open as a scene',
  sceneDocument: 'the level (or one of its sequences)',
  outlinedDocument: 'the level (or a model open as a scene) or an interface',
  detailedDocument:
    'the level (or one of its sequences, or a model open as a scene) or an interface',
  materialGraph: 'a material or a material part',
  materialInstance: 'a material instance',
  particleSystem: 'a particle system',
  ragdollAsset: 'a ragdoll asset',
  dataTable: 'a data table',
  skybox: 'a sky',
  pictureDocument: `a picture (${PICTURE_KINDS})`,
  sequenceDocument: "a Level Sequence's tab on screen (files.open of a .seq.json)",
}

/**
 * Which panels each tab offers, in words, read off the placements: what `editor.showPanel` tells
 * an agent. A panel placed for several tabs is named with each; one placed for every tab, with
 * none.
 */
export const panelsByTab = (): string =>
  Object.entries(REFUSAL_WORDS)
    .flatMap(([requirement, words]) => {
      const ids = PANEL_IDS.filter(id => {
        const placed = PANEL_PLACEMENTS.filter(spec => spec.id === id)
        return (
          placed.every(spec => spec.requires) && placed.some(spec => spec.requires === requirement)
        )
      })
      return ids.length ? [`${ids.join(', ')} with ${words}`] : []
    })
    .join('; ')

/**
 * A panel only another mode brings: asking for it is asking for that mode, and `followModes`
 * raises the panel once the mode has declared it. True when it switched.
 */
function enterModeOf(id: PanelId): boolean {
  const { modes } = PANELS[id]
  if (!modes || modes.includes(useEditorStore.getState().mode)) return false
  act('editor.setMode', { mode: modes[0] })
  return true
}

/** How long a panel asked for may take to be declared: the shell's render after a tab came forward. */
const DECLARED_WITHIN_MS = 2000

/**
 * Shows a panel; refused, with what it waits for, while the tab in front does not offer it.
 * Settled once it is shown: a tab an agent has just brought forward declares its panels on the
 * shell's next render, and a panel shown before that would be shown nowhere.
 *
 * Nothing while the editor loads: no panel shows then, and the step that shows one on the side
 * (`history.jump`, the details' and content's actions, a file read) is done all the same — an
 * error would have an agent take it again. `editor.showPanel`, which asks for the panel alone,
 * refuses first (`panelRefusal`).
 */
export function revealPanel(id: PanelId): Promise<void> {
  const state = panelStateOf()
  if (state.held === 'starting') return Promise.resolve()
  const refusal = panelRefusal(id, state)
  if (refusal) throw new Error(refusal)
  if (enterModeOf(id)) return Promise.resolve()
  if (isDeclared(panelsStore.getState(), id)) {
    panelsStore.getState().show(id)
    return Promise.resolve()
  }
  return settledWithin(
    DECLARED_WITHIN_MS,
    listener => panelsStore.subscribe(listener),
    () => (isDeclared(panelsStore.getState(), id) ? true : undefined),
    () => {
      throw new Error(`The ${id} panel was not offered in time: is its tab still in front?`)
    },
  ).then(() => panelsStore.getState().show(id))
}

/** The Window menu's switch: nothing while the tab in front does not offer it (no row then). */
export function togglePanel(id: PanelId): void {
  if (panelRefusal(id)) return
  if (!enterModeOf(id)) panelsStore.getState().toggle(id)
}

/** `usePanels().isShown`, off a state rather than inside the chassis. */
export function isShownIn(state: PanelsState<PanelId>, id: PanelId): boolean {
  const spec = specOf(arrangedRegistry(state), id)
  return spec !== undefined && shownIn(state, spec.zone)[spec.slot] === id
}

const isDeclared = (state: PanelsState<PanelId>, id: PanelId): boolean =>
  state.registry.some(spec => spec.id === id)

/**
 * Keeps a mode and its panels one fact, whichever side moves. A mode's panel the chassis has
 * just declared comes up, so entering the mode opens it; the last of them leaving the screen —
 * closed, or another panel shown in its half — goes back to Select mode: closing a mode's panel
 * leaves the mode. Leaving a mode needs nothing here: its panels stop being declared.
 * Returns what stops following.
 */
export function followModes(): () => void {
  return panelsStore.subscribe((state, previous) => {
    // Another view brought forward — the maximised viewport — hides panels without leaving a mode.
    if (state.view !== previous.view) return
    const mode = useEditorStore.getState().mode
    const own = PANEL_PLACEMENTS.filter(spec => PANELS[spec.id].modes?.includes(mode))
    for (const { id } of own)
      if (isDeclared(state, id) && !isDeclared(previous, id)) panelsStore.getState().show(id)
    // A tab in front that does not offer them — a script, a material — puts them away the same
    // way: the mode waits for the level to come back to the front.
    if (!own.some(({ id }) => isDeclared(state, id))) return

    const now = panelsStore.getState()
    const shownBefore = own.some(({ id }) => isShownIn(previous, id))
    if (shownBefore && !own.some(({ id }) => isShownIn(now, id)))
      act('editor.setMode', { mode: 'select' })
  })
}

/**
 * The Sequence editor comes up as a sequence's tab comes on screen: declared anew, it is shown in its
 * half of the band, which falls back to the files once no sequence is seen. Returns what stops
 * following.
 */
export function followSequenceEditor(): () => void {
  return panelsStore.subscribe((state, previous) => {
    if (isDeclared(state, 'sequenceEditor') && !isDeclared(previous, 'sequenceEditor'))
      panelsStore.getState().show('sequenceEditor')
  })
}

/**
 * Brings the Sequence editor up in its half while it is offered — a sequence played with the files shown
 * there instead: its transport and its head in sight, its Stop in reach. One not offered yet comes
 * up as it is (`followSequenceEditor`).
 */
export function showSequenceEditor(): void {
  const state = panelsStore.getState()
  if (isDeclared(state, 'sequenceEditor') && !isShownIn(state, 'sequenceEditor'))
    state.show('sequenceEditor')
}

/** The halves open on a first visit: the level editor's default layout. */
export const DEFAULT_OPEN: OpenByZone<PanelId> = {
  left: { primary: 'place' },
  right: { primary: 'outliner', secondary: 'details' },
  bottomLeft: { primary: 'content' },
}

/**
 * The material editor's own arrangement (`@pasquelin/panels`' views: each keeps the panels it had
 * open, the widths are shared), so closing a panel beside a graph does not close it beside the
 * level. A sequence's tab works in the level editor's.
 */
const MATERIAL_VIEW = 'material'

/** The material editor's halves on a first visit: the preview over Details, the graph between. */
const MATERIAL_OPEN: OpenByZone<PanelId> = {
  left: { primary: 'preview', secondary: 'details' },
  right: { primary: 'palette' },
  bottomLeft: { primary: 'content' },
  bottomRight: { primary: 'stats' },
}

/** A particle system's own arrangement: the preview in the centre, Details beside it, nothing
 *  else open. */
const PARTICLE_VIEW = 'particles'

const PARTICLE_OPEN: OpenByZone<PanelId> = {
  right: { primary: 'details' },
  bottomLeft: { primary: 'content' },
}

/** A ragdoll asset's own arrangement: its model in the centre, Details beside it. */
const RAGDOLL_ASSET_VIEW = 'ragdollAsset'

const RAGDOLL_ASSET_OPEN: OpenByZone<PanelId> = {
  right: { primary: 'details' },
  bottomLeft: { primary: 'content' },
}

/** A data table's own arrangement: its rows in the centre, Details beside them, nothing else open. */
const DATA_TABLE_VIEW = 'dataTable'

const DATA_TABLE_OPEN: OpenByZone<PanelId> = {
  right: { primary: 'details' },
  bottomLeft: { primary: 'content' },
}

/** A sky's own arrangement: the sky in the centre, Details beside it, nothing else open. */
const SKYBOX_VIEW = 'skybox'

const SKYBOX_OPEN: OpenByZone<PanelId> = {
  right: { primary: 'details' },
  bottomLeft: { primary: 'content' },
}

/**
 * The files with no arrangement of their own: each kind keeps one, named after it. What the left
 * half holds, it holds because a click asked: the column opens on nothing, and Génération is on
 * the rail. A half with nothing offered closes, and the centre takes the room: an interface keeps
 * its tree and its properties, and a script neither.
 */
const FILE_VIEWS: readonly DocumentKind[] = [
  'code',
  'image',
  'gui',
  'inputMap',
  'animationGraph',
  'hlodLayer',
  'audio',
]

const FILE_OPEN: OpenByZone<PanelId> = {
  right: { primary: 'outliner', secondary: 'details' },
  bottomLeft: { primary: 'content' },
}

/**
 * The centre with no tab in front, the template library: an arrangement of its own, kept and saved
 * apart, so what is opened or closed round the start screen leaves the level's as it was. It opens
 * on the files alone: the columns round it would only say there is no scene, and the library wants
 * their width (the band's Library is not offered: `openDocument`). Named apart from the first
 * `start`, which opened on the level's halves: a saved one would have kept them.
 */
const START_VIEW = 'startScreen'

const START_OPEN: OpenByZone<PanelId> = { bottomLeft: { primary: 'content' } }

/** A picture's own: its stack on the right over Details, the files below. */
const IMAGE_OPEN: OpenByZone<PanelId> = {
  right: { primary: 'layers', secondary: 'details' },
  bottomLeft: { primary: 'content' },
}

/** Where the maximised viewport stands: a view whose zones hold nothing (`maximize.ts`). */
export const MAXIMIZED_VIEW = 'maximized'

/**
 * The editor loading (`editorHeld`): every panel closed, since none has anything to show, the
 * centre given to the start page. A view of its own, so the project's arrangement is left as it
 * was saved and comes back with the project.
 */
const HELD_VIEW = 'held'

/**
 * The editor loaded with no project: `HELD_VIEW`'s like, but what the editor says opens in it
 * (`NO_PROJECT_PANELS`). Apart from it, so a panel opened here is not shown while the next one loads.
 */
const NO_PROJECT_VIEW = 'noProject'

/** The halves each view opens on, a first visit or a Reset Layout: the chassis' `defaultOpen`. */
const OPEN_BY_VIEW: Readonly<Record<string, OpenByZone<PanelId>>> = {
  [DEFAULT_VIEW]: DEFAULT_OPEN,
  [START_VIEW]: START_OPEN,
  [MATERIAL_VIEW]: MATERIAL_OPEN,
  [PARTICLE_VIEW]: PARTICLE_OPEN,
  [RAGDOLL_ASSET_VIEW]: RAGDOLL_ASSET_OPEN,
  [DATA_TABLE_VIEW]: DATA_TABLE_OPEN,
  [SKYBOX_VIEW]: SKYBOX_OPEN,
  ...Object.fromEntries(FILE_VIEWS.map(view => [view, FILE_OPEN])),
  image: IMAGE_OPEN,
  [MAXIMIZED_VIEW]: {},
  [HELD_VIEW]: {},
  [NO_PROJECT_VIEW]: {},
}

/** One entry per view, by the view's name. */
const BY_VIEW = z.record(z.enum(Object.keys(OPEN_BY_VIEW)), z.unknown())

/** What of a stored layout names a view: its open panels and, each view arranging its own rails
 *  (no `placementScope`), where it moved them. */
const STORED_VIEWS = z.object({ views: BY_VIEW, placements: BY_VIEW.optional() })

/**
 * `storage`, a layout saved before read with each view under the name it took (`currentNames`): the
 * arrangement of a tab saved under its earlier name (`physicsAsset`) is found again, and the next
 * write drops that name. An entry saved under both names keeps the new one's.
 */
export const withCurrentViews = (storage: LayoutStorage): LayoutStorage => ({
  read(key) {
    const text = storage.read(key)
    if (text === null) return null
    const stored = parsedJson(text)
    const named = currentNames(STORED_VIEWS, stored)
    return named === stored ? text : JSON.stringify(named)
  },
  write: storage.write,
})

/** Where the chassis keeps the layout: the browser's storage, read under the views' names now. */
export const layoutStorage: LayoutStorage = withCurrentViews(browserStorage())

/**
 * The right column where the Outliner leads it: at the chassis' own 260, a folded vector's X, Y
 * and Z were left under 30 px each in Details below it — the width ADS opens its own right column
 * at when its leader needs room (`assistant`).
 */
const OUTLINED_WIDTH = 460

/** A column Details fills or shares with a material's preview: the room its rows want. */
const DETAILS_WIDTH = 380

const OUTLINED_WIDTHS: SizesByZone = { right: OUTLINED_WIDTH }
const DETAILS_RIGHT: SizesByZone = { right: DETAILS_WIDTH }

/**
 * The width each view opens a zone at, whatever panel leads it: the `opens` every placement in that
 * zone is declared with. The chassis sizes a zone by its leader, so two leaders asking for
 * different widths had the column jump as the rail switched between them. Absent, the chassis'
 * own.
 */
const OPENS_BY_VIEW: Readonly<Record<string, SizesByZone>> = {
  [DEFAULT_VIEW]: OUTLINED_WIDTHS,
  [MATERIAL_VIEW]: { left: DETAILS_WIDTH },
  [PARTICLE_VIEW]: DETAILS_RIGHT,
  [DATA_TABLE_VIEW]: DETAILS_RIGHT,
  [SKYBOX_VIEW]: DETAILS_RIGHT,
  // The file views with a right column: a GUI's, the Outliner's; a picture's, its Layers over
  // Details, whose rows want the same room.
  gui: OUTLINED_WIDTHS,
  image: DETAILS_RIGHT,
}

export const openOfView = (view: string): OpenByZone<PanelId> => OPEN_BY_VIEW[view] ?? DEFAULT_OPEN

/**
 * Reset Layout: the view in front's own halves, as a first visit lays them. Laid over the chassis'
 * `reset`, which opens any half its defaults leave out on the first panel declared there: a column
 * closed on purpose would come back open on Génération.
 */
export function resetLayout(): void {
  panelsStore.getState().reset()
  const { view, views } = panelsStore.getState()
  panelsStore.setState({ views: { ...views, [view]: openOfView(view) } })
}

/**
 * Brings `view` forward, its defaults handed to the chassis first, as ADS's `declarePanelsOf`
 * writes `defaults` before `setView`. A view met for the first time is seeded with them too: the
 * chassis settles it against what is declared now — the last tab's panels — and fills any half
 * they leave out by declaration order.
 */
export function enterView(view: string): void {
  const { view: shown, views } = panelsStore.getState()
  if (shown === view) return
  const open = openOfView(view)
  panelsStore.setState(
    Object.hasOwn(views, view)
      ? { defaults: open }
      : { defaults: open, views: { ...views, [view]: open } },
  )
  panelsStore.getState().setView(view)
}

/**
 * The views that follow the tab in front, the start screen's while there is none, as against one
 * brought forward over them all (maximised).
 */
const DOCUMENT_VIEWS: readonly string[] = [
  HELD_VIEW,
  NO_PROJECT_VIEW,
  DEFAULT_VIEW,
  START_VIEW,
  MATERIAL_VIEW,
  PARTICLE_VIEW,
  RAGDOLL_ASSET_VIEW,
  DATA_TABLE_VIEW,
  SKYBOX_VIEW,
  ...FILE_VIEWS,
]

function documentView({ documentKind: kind, held }: PanelState): string {
  if (held === 'starting') return HELD_VIEW
  if (held === 'noProject') return NO_PROJECT_VIEW
  if (kind === null) return START_VIEW
  if (kind === 'material') return MATERIAL_VIEW
  if (kind === 'particleSystem') return PARTICLE_VIEW
  if (kind === 'ragdollAsset') return RAGDOLL_ASSET_VIEW
  if (kind === 'dataTable') return DATA_TABLE_VIEW
  if (kind === 'skybox') return SKYBOX_VIEW
  return FILE_VIEWS.includes(kind) ? kind : DEFAULT_VIEW
}

/** Brings forward the arrangement the tab in front is worked in. */
export const enterDocumentView = (): void => enterView(documentView(panelStateOf()))

/**
 * Follows the tab in front into its arrangement, unless a view stands over them all; the editor
 * held, into `HELD_VIEW` or `NO_PROJECT_VIEW` whatever stands (a maximised viewport has nothing to
 * show then).
 */
export function followDocuments(): () => void {
  const follow = () => {
    const state = panelStateOf()
    if (state.held || DOCUMENT_VIEWS.includes(panelsStore.getState().view))
      enterView(documentView(state))
  }
  follow()
  const stop = useFrontDocument.subscribe(follow)
  const stopComing = followSceneComing(follow)
  const stopHeld = followEditorHeld(follow)
  return () => {
    stop()
    stopComing()
    stopHeld()
  }
}
