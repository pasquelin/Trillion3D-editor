import { z } from 'zod'
import { templateStem } from '@/features/library/templateWords'
import {
  UiElementType,
  UiChildType,
  holdsChildren,
  type UiBinding,
  type UiElement,
} from '@shared/domain/ui'
import { UI_RESOLUTIONS, UiResolutionPreset, uiResolutionOf } from '@shared/domain/uiResolution'
import { uiJsonSchema } from '@shared/domain/uiSchema'
import {
  defineAction,
  editContext,
  RefusalForPerson,
  refusalOfModules,
  runPart,
  type ActionDef,
} from '@/core/actions/registry'
import { composed, type Command } from '@/core/history'
import {
  duplicateUiElements,
  groupUiElements,
  removeUiBindings,
  removeUiElements,
  reparentUiElements,
  setUiBinding,
  setUiFlag,
  setUiFlags,
  updateUiElement,
} from '@/engines/gui/guiCommands'
import type { GuiState } from '@/engines/gui/guiState'
import { createFields } from '@/features/document/fileDocumentFamily'
import { projectDocuments } from '@/features/play/projectDocuments'
import { frontPathOf, openDocument } from '@/features/shell/documents'
import { newId } from '@/helpers/ids'
import { GUI_EXTENSION, documentStemOf } from '@/model/project'
import { createFromTemplate } from '@/project/createFromTemplate'
import { UI_BINDABLE } from '@/runtime/ui/guiLayer'
import { childrenOf, elementById } from '@/runtime/ui/uiTree'
import {
  guiEntryOf,
  guiOf,
  isGuiDirty,
  redoGui,
  runGuiCommand,
  selectInGui,
  undoGui,
  useGuis,
} from '@/stores/gui'
import { useLevelStore } from '@/stores/level'
import { sameOrder } from '@shared/collections'
import { gameModeOf, projectGameMode } from '@/model/gameMode'
import { SequencePlaySettings } from '@/model/level'
import { noProject, openGameMode } from '@/stores/project'
import { normalizePath } from '@/vfs/types'
import { addUiElementOfType } from './guiEdits'
import { createGuiFile, ensureGui, saveGui } from './guiFiles'
import { GUI_TEMPLATE_IDS, GuiTemplate } from './guiLibrary'
import {
  clickRefused,
  elementNamed,
  modulesOfClick,
  modulesOfCopies,
  patchKey,
  patchedElement,
} from './guiPatch'
import { fitGuiToPanel, guiToActualSize, setGuiResolution, zoomGuiIn, zoomGuiOut } from './guiView'

/**
 * The GUI editor as agents drive it — AI Desktop Studio's interface commands (add, remove,
 * reparent, duplicate, group, flags, resolution, selection) and what its format holds but its
 * window does not edit yet (element fields, bindings), each one an undoable step of the interface's
 * own history. The toolbar, the Outliner and the Details panel run these same actions.
 */

const FORMAT_HINT =
  'An interface is a .ui.json (AI Desktop Studio format): { version: 1, mode: "screen", design: { width, height }, root: <screen>, bindings: [] }. Every element has id, type, name, visible, enabled, locked, place { anchor, pivot (topLeft|top|topRight|left|center|right|bottomLeft|bottom|bottomRight), offset { x, y } px from the anchor, size { width, height } (sizing: { mode: "auto" } | { mode: "stretch" } | { mode: "fixed", length: { unit: "px"|"percent", value } }; shorthands accepted: 320, "320px", "50%", "auto", "stretch"), min, max (0 = none), aspect (width over height, the height then follows; 0 = none), margin, grow (a share of the free room of a stack, read only under a stack) }, style { background ({ kind: "none" } | { kind: "color", color: "#rrggbb" } | { kind: "image", assetId: <texture project path>, fit }; shorthand "#rrggbb" or "none"), border { width, color, radius }, opacity 0-1, padding (edges or one number) }, interaction { action (the word scripts receive in onUiAction; on any element, makes it clickable), focusable (held in the file, nothing reads it yet), cursor (default|pointer|text|notAllowed; worn only over a control or an element with an action) }. Types: screen (the root), panel, stack { direction row|column, gap, align start|center|end|stretch, justify start|center|end|between|around, wrap }, grid { columns, gap, align }, scroll { axis } (held in the file; nothing scrolls or clips yet, so it acts as a panel), spacer, text { value, font { source: "embedded", family: "Lato"|"IBM Plex Serif"|"IBM Plex Mono" }, size, weight, align left|center|right, color, wrap } (shorthand text: "words"), image { assetId, fit contain|cover|fill|none, tint }, button (text + children; onClick, what it does itself when clicked: see the patch of gui.updateElement), progress { value, min, max, fill, track (drawn only while style.background is none) }, slider { value, min, max, step }, input { value, placeholder, maxLength, secret }, checkbox { checked }. Containers (screen, panel, stack, grid, scroll, button) hold children. A stack or grid lays its children out, ignoring their anchor, pivot and offset; anything else places them by anchor and offset. Call gui.schema for the full JSON schema.'

const PATH = z
  .string()
  .optional()
  .describe(
    `The interface, a ${GUI_EXTENSION} project path such as "GUI/HUD.ui.json". Default: the interface whose tab is in front.`,
  )
const IDS = z
  .array(z.string())
  .optional()
  .describe('Element ids (or names). Default: the selection.')
const PATCH = z
  .record(z.string(), z.unknown())
  .describe(
    `Fields merged over the element, in the file format (nested objects merge, the rest is replaced): name, visible, enabled, place, style, interaction, the type field (text, image, stack, grid, scroll, progress, slider, input, checkbox) and a button's onClick — what it does itself when clicked, no script needed, after the scripts hear its action: { kind: "openScene", travel?: { scene: <a .scene.json project path>, start?: <the label of a Player Start there; absent, the one the scene names, else its first> } } takes the player there as a trigger's door does; { kind: "playSequence", sequence?: <its .seq.json path, its file name or a sequence player's name>, ${Object.keys(SequencePlaySettings.shape).join(', ')} (each optional, a Sequence Player's setting, at its default when left out) } plays it anew as game.playSequence(sequence, settings) does; what names nothing does nothing. Either kind takes closeInterface?: true closes the interface the button belongs to once its click has run, as game.ui.close does (a menu leaving the screen to the intro it plays); off by default. onClick is replaced whole, a nested null left out (start: null), null takes it off; refused on another type, or misspelt.`,
  )

const noGui = () =>
  noProject() ??
  (frontPathOf('gui') || Object.keys(useGuis.getState().entries).length
    ? null
    : 'No interface is open: create one with gui.create or open one with gui.open')

/** The interface an action acts on, read into the store; its tab opened when the person should see it. */
async function target(path: string | undefined, open = true): Promise<string> {
  const chosen = path ? normalizePath(path) : frontPathOf('gui')
  if (!chosen)
    throw new Error(
      'No interface tab is in front: pass path (gui.list shows them) or make one with gui.create',
    )
  await ensureGui(chosen)
  if (open) openDocument('gui', chosen)
  return chosen
}

const stateOf = (path: string): GuiState => guiOf(useGuis.getState(), path)

function element(path: string, ref: string): UiElement {
  const found = elementNamed(stateOf(path).document.root, ref)
  if (!found) throw new Error(`No element "${ref}" in ${path}: call gui.get to see its tree`)
  return found
}

const idsOf = (path: string, refs: readonly string[] | undefined): readonly string[] =>
  refs?.length ? refs.map(ref => element(path, ref).id) : stateOf(path).selectedIds

function step(path: string, command: Command<GuiState>, refusal: string): void {
  if (!runGuiCommand(path, command)) throw new Error(refusal)
}

/** One element as an agent reads it back: what it is, and its children by id. */
const summary = (one: UiElement) => ({ ...one, children: childrenOf(one).map(child => child.id) })

const viewOf = {
  in: zoomGuiIn,
  out: zoomGuiOut,
  fit: fitGuiToPanel,
  actual: guiToActualSize,
} satisfies Record<string, (path: string) => void>

const ZOOMS = ['in', 'out', 'fit', 'actual'] satisfies (keyof typeof viewOf)[]

const SOURCE = z.discriminatedUnion('kind', [
  z
    .object({ kind: z.literal('game'), path: z.string().min(1) })
    .describe('A value of game.state, by key or dotted path: "score", "player.health"'),
  z
    .object({
      kind: z.literal('component'),
      entity: z.string().min(1).describe('The actor, by name or id'),
      component: z.string().min(1).describe('The component, by type ("script") or id'),
      field: z.string().min(1).describe('The prop: "speed"'),
    })
    .describe("A prop of an actor's component"),
])

/** The interfaces the open scene shows from its start: its own, else its project's. */
function playedInterfaces(): readonly string[] {
  const level = useLevelStore.getState().level
  return level ? gameModeOf(openGameMode(), level.settings).gui : []
}

const GUI_READ_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'gui.list',
    title: 'actions.gui.list',
    description:
      "Lists the interfaces (.ui.json) of the project with their name (what game.ui.open takes), whether a tab holds them, unsaved changes, and whether the open scene shows them when it starts (its own interfaces, else its project's game mode's).",
    input: z.object({}),
    risk: 'read',
    unavailable: noProject,
    run: async () => {
      const shown = new Set(playedInterfaces())
      const state = useGuis.getState()
      return {
        interfaces: (await projectDocuments('gui').list()).map(path => ({
          path,
          name: documentStemOf(path),
          loaded: guiEntryOf(path) !== null,
          dirty: isGuiDirty(state, path),
          shownInLevel: shown.has(path),
        })),
      }
    },
  }),
  defineAction({
    name: 'gui.get',
    title: 'actions.gui.get',
    description: `Reads an interface: its design resolution, its element tree (each element whole, children as nested elements), its bindings, the selection and whether it has unsaved changes. ${FORMAT_HINT}`,
    input: z.object({ path: PATH }),
    risk: 'read',
    unavailable: noProject,
    run: async ({ path }) => {
      const at = await target(path, false)
      const { document, selectedIds } = stateOf(at)
      return {
        path: at,
        design: document.design,
        resolution: uiResolutionOf(document.design),
        mode: document.mode,
        root: document.root,
        bindings: document.bindings,
        selection: selectedIds,
        dirty: isGuiDirty(useGuis.getState(), at),
        trouble: guiEntryOf(at)?.trouble ?? null,
      }
    },
  }),
  defineAction({
    name: 'gui.schema',
    title: 'actions.gui.schema',
    description:
      'The JSON schema of a .ui.json (AI Desktop Studio interface format, version 1), the element types, the templates and the resolution presets.',
    input: z.object({}),
    risk: 'read',
    run: () => ({
      schema: uiJsonSchema(),
      types: UiElementType.options,
      templates: GUI_TEMPLATE_IDS,
      resolutions: UI_RESOLUTIONS,
      bindable: UI_BINDABLE,
    }),
  }),
  defineAction({
    name: 'gui.open',
    title: 'actions.gui.open',
    description: 'Opens an interface in the GUI editor, in a tab in the centre.',
    input: z.object({ path: z.string().min(1) }),
    risk: 'read',
    unavailable: noProject,
    run: async ({ path }) => ({ path: await target(path) }),
  }),
  defineAction({
    name: 'gui.select',
    title: 'actions.gui.select',
    description:
      'Selects elements of an interface (ids or names): the Outliner, the page and the Details panel show them. mode toggle adds or removes.',
    input: z.object({
      path: PATH,
      ids: z.array(z.string()),
      mode: z.enum(['replace', 'toggle']).default('replace'),
    }),
    risk: 'read',
    unavailable: noGui,
    run: async ({ path, ids, mode }) => {
      const at = await target(path, false)
      selectInGui(
        at,
        ids.map(ref => element(at, ref).id),
        mode,
      )
      return { selection: stateOf(at).selectedIds }
    },
  }),
  defineAction({
    name: 'gui.view',
    title: 'actions.gui.view',
    description:
      'Frames the interface page in its tab: zoom in, out, fit (the whole page) or actual (one page pixel per screen pixel). Changes no file.',
    input: z.object({ path: PATH, zoom: z.enum(ZOOMS) }),
    risk: 'read',
    unavailable: noGui,
    run: async ({ path, zoom }) => {
      const at = await target(path)
      viewOf[zoom](at)
      return { path: at, zoom }
    },
  }),
]

/** The templates by family, as an agent reads them in `gui.create`. */
const GUI_FILE_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'gui.create',
    title: 'actions.gui.create',
    description: `Creates an interface file from a template in <name>.ui.json of the folder of the gui role (GUI by default, found by its role marker) or of folder, opens it in the GUI editor and returns its path. showInLevel also makes the open scene show it when the game starts. library.list { kind: "gui" } says what every template does. The essentials: empty, hud (a score and a health bar), mainMenu (a title and Play / Quit buttons), pause (a veil and Resume / Quit), mainMenuControls and pauseControls (the same with a Controls button). Their words are English placeholders to replace. Every control carries an interaction.action that scripts receive in onUiAction, slider and checkbox values in event.value: gui.get lists them. The huds and hud elements hold no control, so they leave the pointer to the game, and their readings are bound to game.state keys (gui.get lists document bindings: a script writes game.state.health = 50 and the bar, which runs from 0 to 100, follows; until then the placeholder shows). ${FORMAT_HINT}`,
    input: z.object({
      template: GuiTemplate.default('empty'),
      ...createFields('HUD', 'gui'),
      showInLevel: z.boolean().default(false),
    }),
    risk: 'files',
    unavailable: noProject,
    run: async ({ name, template, folder, open, showInLevel }, source) => {
      const { path } = await createFromTemplate({
        role: 'gui',
        extension: GUI_EXTENSION,
        stem: templateStem('gui', template),
        name,
        folder,
        value: template,
        create: createGuiFile,
      })
      if (open) openDocument('gui', path)
      if (showInLevel) await runPart('gui.showInLevel', { path }, source)
      return { path, name: documentStemOf(path), root: stateOf(path).document.root.id }
    },
  }),
  defineAction({
    name: 'gui.save',
    title: 'actions.gui.save',
    description:
      'Writes an interface to its .ui.json. Refused for a file that did not open (written by a newer build, or damaged), so it is never overwritten with an empty screen.',
    input: z.object({ path: PATH }),
    risk: 'files',
    unavailable: noGui,
    run: async ({ path }) => {
      const at = await target(path, false)
      await saveGui(at)
      return { path: at }
    },
  }),
]

const GUI_EDIT_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'gui.addElement',
    title: 'actions.gui.addElement',
    description: `Adds an element of a type to an interface, inside parentId (a container; default: inside the selected container, or beside the selected element, or on the screen), at index (default: last), with optional name and fields (props, merged as gui.updateElement does). Selects it and returns its id. ${FORMAT_HINT}`,
    input: z.object({
      path: PATH,
      type: UiChildType,
      parentId: z.string().optional().describe('Container id or name'),
      index: z.number().int().min(0).optional(),
      name: z.string().optional(),
      props: PATCH.optional(),
    }),
    risk: 'edit',
    unavailable: noProject,
    module: ({ props }) => (props ? modulesOfClick(props) : []),
    run: async ({ path, type, parentId, index, name, props }) => {
      const refused = props && clickRefused(type, props)
      if (refused) throw new Error(refused)
      const at = await target(path)
      const parent = parentId ? element(at, parentId) : null
      if (parent && !holdsChildren(parent.type))
        throw new Error(`${parent.name || parent.id} is a ${parent.type}, which holds no children`)
      const id = addUiElementOfType(at, type, parent?.id, index, made =>
        patchedElement(made, { ...props, ...(name === undefined ? {} : { name }) }, newId),
      )
      const added = elementById(stateOf(at).document.root, id)
      return { id, element: added ? summary(added) : null }
    },
  }),
  defineAction({
    name: 'gui.updateElement',
    title: 'actions.gui.updateElement',
    description: `Changes an element's fields (patch merged over it; id, type and children stay). One undo step per field edited in a row. Returns the element as it now is. ${FORMAT_HINT}`,
    input: z.object({ path: PATH, id: z.string().describe('Element id or name'), patch: PATCH }),
    risk: 'edit',
    unavailable: noProject,
    // A click of a module the project switched off (playing a sequence) refused, as is its action.
    module: ({ patch }) => modulesOfClick(patch),
    run: async ({ path, id, patch }) => {
      const within = editContext()
      const at = await target(path)
      const before = element(at, id)
      const refused = clickRefused(before.type, patch)
      if (refused) throw new Error(refused)
      const next = patchedElement(before, patch, newId)
      const command = updateUiElement(before.id, patchKey(patch), next)
      within(() => runGuiCommand(at, command, true))
      const after = elementById(stateOf(at).document.root, before.id)
      return { element: after ? summary(after) : null }
    },
  }),
  defineAction({
    name: 'gui.removeElements',
    title: 'actions.gui.removeElements',
    description:
      'Removes elements (and what they hold) from an interface. The screen itself cannot be removed.',
    input: z.object({ path: PATH, ids: IDS }),
    risk: 'edit',
    unavailable: noGui,
    run: async ({ path, ids }) => {
      const at = await target(path)
      const chosen = idsOf(at, ids)
      step(at, removeUiElements(chosen), 'Nothing to remove: select elements or pass ids')
      return { removed: chosen }
    },
  }),
  defineAction({
    name: 'gui.moveElements',
    title: 'actions.gui.moveElements',
    description:
      'Hangs elements from another container (parentId: an element id or name), at index among its children (default: last), in one undo step. Refused into an element that holds no children or into their own subtree. To move an element on screen, change place.offset with gui.updateElement.',
    input: z.object({
      path: PATH,
      ids: IDS,
      parentId: z.string(),
      index: z.number().int().min(0).optional(),
    }),
    risk: 'edit',
    unavailable: noGui,
    run: async ({ path, ids, parentId, index }) => {
      const at = await target(path)
      const parent = element(at, parentId)
      const chosen = idsOf(at, ids)
      step(
        at,
        reparentUiElements(chosen, parent.id, index),
        `${parent.name || parent.id} cannot hold these elements`,
      )
      return { parentId: parent.id, moved: chosen }
    },
  }),
  defineAction({
    name: 'gui.duplicateElements',
    title: 'actions.gui.duplicateElements',
    description:
      'Copies elements (with what they hold, under new ids) right after each original, and selects the copies. Returns their ids.',
    input: z.object({ path: PATH, ids: IDS }),
    risk: 'edit',
    unavailable: noGui,
    run: async ({ path, ids }) => {
      const at = await target(path)
      const chosen = idsOf(at, ids)
      // A copy writes its clicks again: one of a module switched off is refused, as by
      // `gui.addElement` — read here, the elements being the interface's, which the input names.
      const { root } = stateOf(at).document
      const copied = chosen.flatMap(id => elementById(root, id) ?? [])
      const off = refusalOfModules(modulesOfCopies(copied))
      if (off) throw new RefusalForPerson(off.error, off.toPerson)
      step(at, duplicateUiElements(chosen, newId), 'Nothing to duplicate')
      return { ids: stateOf(at).selectedIds }
    },
  }),
  defineAction({
    name: 'gui.groupElements',
    title: 'actions.gui.groupElements',
    description:
      'Files sibling elements into a new panel laid where the first of them stood, and selects it. Returns the panel id. Refused for elements of different parents.',
    input: z.object({ path: PATH, ids: IDS }),
    risk: 'edit',
    unavailable: noGui,
    run: async ({ path, ids }) => {
      const at = await target(path)
      step(at, groupUiElements(idsOf(at, ids), newId), 'Only siblings group into one panel')
      return { id: stateOf(at).selectedIds.at(-1) ?? null }
    },
  }),
  defineAction({
    name: 'gui.setFlag',
    title: 'actions.gui.setFlag',
    description:
      'Sets visible, enabled or locked (locked: the editor page does not pick or drag it; the game ignores it) on elements. Without value, the batch flips to what the first of them is not.',
    input: z.object({
      path: PATH,
      ids: IDS,
      flag: z.enum(['visible', 'enabled', 'locked']),
      value: z.boolean().optional(),
    }),
    risk: 'edit',
    unavailable: noGui,
    run: async ({ path, ids, flag, value }) => {
      const at = await target(path)
      const chosen = idsOf(at, ids)
      const command =
        value === undefined
          ? setUiFlags(chosen, flag)
          : composed<GuiState>(
              `ui.${flag}:${chosen.join(',')}`,
              chosen.map(id => setUiFlag(id, flag, value)),
            )
      runGuiCommand(at, command)
      return { ids: chosen, flag }
    },
  }),
  defineAction({
    name: 'gui.setResolution',
    title: 'actions.gui.setResolution',
    description:
      'The design resolution the interface is composed at: a preset (desktopHd 1920×1080, desktop720 1280×720, phonePortrait 390×844, phoneLandscape 844×390) or width and height. A reference, never a scale: anchors absorb another screen shape at play time.',
    input: z.object({
      path: PATH,
      preset: UiResolutionPreset.optional(),
      width: z.number().int().min(1).optional(),
      height: z.number().int().min(1).optional(),
    }),
    risk: 'edit',
    unavailable: noGui,
    run: async ({ path, preset, width, height }) => {
      const at = await target(path)
      const design = stateOf(at).document.design
      const size = preset
        ? UI_RESOLUTIONS[preset]
        : { width: width ?? design.width, height: height ?? design.height }
      // Through the view helper, which reframes the page after the edit.
      setGuiResolution(at, size)
      return { design: stateOf(at).document.design }
    },
  }),
  defineAction({
    name: 'gui.bind',
    title: 'actions.gui.bind',
    description: `Binds a property of an element to a value the running game holds, read every frame: value (a text's or button's words, a progress or slider value, a checkbox, an input's text; a panel, stack, grid, scroll, spacer or image shows none), visible or enabled (read only by what holds children or answers a gesture). source { kind: "game", path: "score" } reads game.state.score (scripts write game.state); { kind: "component", entity, component, field } reads a prop of an actor's component. fallback is shown while the source holds nothing. Replaces a binding of the same property.`,
    input: z.object({
      path: PATH,
      element: z.string().describe('Element id or name'),
      property: z.enum(UI_BINDABLE).default('value'),
      source: SOURCE,
      fallback: z.union([z.string(), z.number(), z.boolean(), z.null()]).default(null),
    }),
    risk: 'edit',
    unavailable: noGui,
    run: async ({ path, element: ref, property, source, fallback }) => {
      const at = await target(path)
      const binding: UiBinding = { element: element(at, ref).id, property, source, fallback }
      runGuiCommand(at, setUiBinding(binding))
      return { binding }
    },
  }),
  defineAction({
    name: 'gui.unbind',
    title: 'actions.gui.unbind',
    description: "Removes an element's binding for one property, or all of its bindings.",
    input: z.object({
      path: PATH,
      element: z.string(),
      property: z.string().optional(),
    }),
    risk: 'edit',
    unavailable: noGui,
    run: async ({ path, element: ref, property }) => {
      const at = await target(path)
      runGuiCommand(at, removeUiBindings(element(at, ref).id, property))
      return { bindings: stateOf(at).document.bindings }
    },
  }),
  defineAction({
    name: 'gui.undo',
    title: 'actions.gui.undo',
    description: 'Undoes the last edit of an interface (its own history, apart from the scene).',
    input: z.object({ path: PATH }),
    risk: 'edit',
    unavailable: noGui,
    run: async ({ path }) => ({ undone: undoGui(await target(path)) }),
  }),
  defineAction({
    name: 'gui.redo',
    title: 'actions.gui.redo',
    description: 'Redoes the last undone edit of an interface.',
    input: z.object({ path: PATH }),
    risk: 'edit',
    unavailable: noGui,
    run: async ({ path }) => ({ redone: redoGui(await target(path)) }),
  }),
  defineAction({
    name: 'gui.showInLevel',
    title: 'actions.gui.showInLevel',
    description:
      "Makes the open scene show an interface over the game from its start (shown: true), above those it already shows, or stop showing it. It starts from what the scene shows — its own interfaces, else its project's game mode's (project.update game.gui) — and writes the result as the scene's own settings.gui — unless it is the project's list again, which the scene then follows (undoable; save the scene; level.updateSettings inherit [\"gui\"] gives it back to the project). Scripts open and close any interface at run time with game.ui.open / game.ui.close.",
    input: z.object({ path: PATH, shown: z.boolean().default(true) }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, shown }, source) => {
      const at = await target(path, false)
      if (!useLevelStore.getState().level) throw new Error('No scene is open; call level.open')
      const kept = playedInterfaces().filter(one => one !== at)
      const next = shown ? [...kept, at] : kept
      // The project's list again: the scene follows its project, rather than holding a copy of it.
      const theirs = projectGameMode(openGameMode()).gui
      await runPart(
        'level.updateSettings',
        sameOrder(next, theirs) ? { inherit: ['gui'] } : { gui: next },
        source,
      )
      return { gui: playedInterfaces() }
    },
  }),
]

export const GUI_ACTIONS: ActionDef[] = [
  ...GUI_READ_ACTIONS,
  ...GUI_FILE_ACTIONS,
  ...GUI_EDIT_ACTIONS,
]
