import { z } from 'zod'
import { isolationReport } from '@/features/viewport/levelIsolation'
import { MODE_SECTIONS } from '@/features/viewport/modeSections'
import { runViewportTool } from '@/features/viewport/runViewportTool'
import { landscapeGreyNow } from '@/features/viewport/landscapeTools'
import { armedTool } from '@/features/viewport/viewportToolFacts'
import { useFoliageStore } from '@/features/foliage/foliageStore'
import { litTool, useLandscapeStore } from '@/features/landscape/landscapeStore'
import { sectionShown, showSection, toolOfSection, useToolSections } from '@/stores/toolSections'
import { isMaximized } from '@/features/shell/maximize'
import { editorStarting, showEditorNow } from '@/features/shell/editorStart'
import {
  allActions,
  defineAction,
  isPersonSource,
  type ActionDef,
  type ActionSource,
} from '@/core/actions/registry'
import {
  clearLog,
  EDITOR_MODES,
  EditorModeSchema,
  type EditorMode,
  LOG_LEVELS,
  LOG_TOPICS,
  useEditorStore,
  useLogStore,
} from '@/stores/editor'
import { isLevelDirty, selectActors, useLevelStore } from '@/stores/level'
import { noProject, projectFs, useProjectStore } from '@/stores/project'
import { RECENT_DOCUMENTS, recentDocumentsIn } from '@/features/shell/recentDocuments'
import { projectModules } from '@/engine/openProjectModules'
import { moduleOfMode, modesOf } from '@/features/viewport/documentModes'
import { keepToModelMode } from '@/features/viewport/frontDocument'
import { PANEL_IDS, panelRefusal, panelsByTab, revealPanel } from '@/features/shell/panels'
import {
  DocumentKind,
  documentIdParts,
  documentOf,
  fileTitleOf,
  isSequenceTab,
  otherTabs,
  openDocuments,
  openTabsSaid,
  sequenceEditorTrail,
  shownSequence,
  showOpenDocument,
  frontKind,
  tabsHolding,
  useFrontDocument,
} from '@/features/shell/documents'
import { holdsUnsavedWork } from '@/features/document/documentKinds'
import { heldSequence } from '@/features/sequenceEditor/sequenceDocuments'
import { onTrail, sequenceEditorUnsaved } from '@/features/sequenceEditor/sequenceEditorTrail'
import { workingSceneSaid } from '@/features/sequenceEditor/workingScene'
import { useSequenceViewOptions } from '@/stores/sequenceView'
import { closeTabs, KEPT, LeavingAnswer } from '@/features/shell/Document/unsavedDocuments'
import { i18n } from '@/i18n/i18n'
import { normalizePath } from '@/vfs/types'
import { isSupportedLanguage } from '@shared/i18n/languages'

/** The modes whose tools are brushes: on the ground, the foliage, a surface — never an actor. */
const BRUSH_MODES: ReadonlySet<EditorMode> = new Set(['landscape', 'foliage', 'sculpt'])

/** The engine's site: its course and guides, the API reference, examples and a sandbox. */
const SITE = 'https://www.trillion3d.com'
const HELP_PAGES = ['learn', 'api', 'examples', 'sandbox'] satisfies string[]

/**
 * A page of the site in the editor's language: `#/<language>/<area>/<entry>`. The site speaks the
 * same fifteen languages; English for the pseudo-locale.
 */
export const helpUrl = (page: string, topic?: string) =>
  `${SITE}/#/${isSupportedLanguage(i18n.language) ? i18n.language : 'en'}/${page}${topic ? `/${encodeURIComponent(topic)}` : ''}`

/** A tab an agent names: `"level"`, else the file it holds (`normalizePath` writes it as tabs do). */
const TabPath = z
  .string()
  .min(1)
  .describe('"level", or the path of the file an open tab holds, e.g. "Images/Photo.png"')

/**
 * Two views of one file holding unsaved work each — a control map's form and its text —, closed
 * together: saved one after the other, the second would write its own text over the first's work.
 * Refused: the agent closes one view at a time, by its `kind`.
 */
function refuseUnsavedViews(closing: readonly string[]): void {
  const unsaved = closing.flatMap(id => documentOf(id) ?? []).filter(holdsUnsavedWork)
  const twice = [...new Set(unsaved.map(view => view.path))].flatMap(path => {
    const views = unsaved.filter(view => view.path === path).map(view => view.kind)
    return views.length > 1 ? [`${path} (${views.join(', ')})`] : []
  })
  if (twice.length)
    throw new Error(
      `Open in several views each holding unsaved work: ${twice.join('; ')}. Saved together, one would write over the other: close one view at a time, passing kind.`,
    )
}

/** The modes whose column comes in sections, each with its sections (`MODE_SECTIONS`). */
const SECTIONED = EDITOR_MODES.flatMap(mode => {
  const sections = MODE_SECTIONS[mode]
  return sections ? [{ mode, sections }] : []
})

/** Every section of every mode: what `section` takes, then checked against the mode's own. */
const SECTION_IDS = [
  ...new Set(SECTIONED.flatMap(({ sections }) => sections.list.map(one => one.id))),
]

/** The sections as an agent reads them: `landscape: manage (create, import, …), sculpt (…)`. */
const SECTIONS_SAID = SECTIONED.map(({ mode, sections }) => {
  const said = sections.list.map(section => {
    const tools = sections.tools.filter(tool => tool.section === section.id)
    return `${section.id} (${tools.map(tool => tool.id).join(', ')})`
  })
  return `${mode}: ${said.join(', ')}`
}).join('; ')

/**
 * A section shown that hides or greys the tool in hand arms the tool it brings (`toolOfSection`),
 * as a click on it does, asked by the same `source`: a drag never works with a tool the column
 * does not show, nor one it greys. The walk aside: it ends, the tool stays.
 */
function armShownSection(mode: EditorMode, section: string, source: ActionSource): void {
  const held = armedTool({
    navigating: false,
    gizmoMode: useEditorStore.getState().gizmoMode,
    mode,
    lit: litTool(useLandscapeStore.getState()),
    foliage: useFoliageStore.getState().tool,
  })
  // Greyed as the column greys it (`deriveViewportTools`): what the level lacks for the tool.
  const tool = toolOfSection(mode, section, held, landscapeGreyNow())
  if (tool) runViewportTool(tool, source)
}

/** The editor itself: what it can do, what it shows, what it said. */

/**
 * The scene the sequence shown works with and what its tab shows, as `editor.state` tells an
 * agent; both null while no sequence is shown, or one not read yet.
 */
function shownSequenceSaid() {
  const path = shownSequence()
  const sequence = path ? heldSequence(path) : null
  return sequence ? workingSceneSaid(sequence) : { workingScene: null, tabShows: null }
}

/** How the sequence's tab looks at the scene, as `editor.state` tells an agent. */
function sequenceViewSaid() {
  const { lockCuts, letterbox, aspect, safeFrames } = useSequenceViewOptions.getState()
  return { lockCameraCuts: lockCuts, letterbox, aspect, safeFrames }
}

export const EDITOR_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'editor.help',
    title: 'actions.editor.help',
    description:
      'The Trillion3D site, to learn the engine or look something up: learn (course and guides), api (the reference of every class, function and option), examples (runnable scenes with their code), sandbox (try code live). topic opens one entry, e.g. api + "Material". Returns the URL; from the menu it also opens it.',
    input: z.object({ page: z.enum(HELP_PAGES).default('learn'), topic: z.string().optional() }),
    risk: 'read',
    run: ({ page, topic }, source) => {
      const url = helpUrl(page, topic)
      // An agent reads the URL; a person gets the page.
      if (source === 'ui' || source === 'menu' || source === 'shortcut')
        window.open(url, '_blank', 'noopener')
      return { url }
    },
  }),
  defineAction({
    name: 'editor.listActions',
    title: 'actions.editor.listActions',
    description: 'Lists every action of the editor with its description and risk. Start here.',
    input: z.object({
      prefix: z
        .string()
        .optional()
        .describe('Only actions whose name starts with it, e.g. "level."'),
    }),
    risk: 'read',
    run: ({ prefix }) =>
      allActions()
        .filter(a => !prefix || a.name.startsWith(prefix))
        .map(a => ({ name: a.name, description: a.description, risk: a.risk })),
  }),
  defineAction({
    name: 'editor.state',
    title: 'actions.editor.state',
    description:
      'What the editor shows now: the open project and scene, unsaved changes, the open tabs of the centre (documents: kind, path, title, unsaved — what editor.showDocument and editor.closeDocument name; the Level Sequence open, one at a time, among them as kind levelSequence: its tab is its own view — of the open scene’s world when the sequence works with that scene, titled after both, « Intro — Main »; else of a stage of its own, titled after the sequence alone —, its tracks in the Sequence editor below), the Sequence editor’s trail (sequenceEditor.trail: the sequences gone down through to the one it shows, outermost first, that one last — its breadcrumb, empty while it shows none; sequenceEditor.workingScene: the scene the one shown works with, { id, open, path and name while open }, null for none (levelSequence.link); sequenceEditor.tabShows: what its tab shows — the world the sequence acts on —, "scene" (the open scene’s world, whose actors it binds and keys) or "stage" (a stage of its own: the sky, lights and grid of a new empty scene and only what the sequence carries, all it acts on), null while none is shown; sequenceEditor.unsaved: those the trail went into, gone back up from included, holding unsaved work, which are settled together when the trail ends; sequenceEditor.offTrail: Level Sequences holding unsaved work the trail does not hold — edited by path, unseen —, which levelSequence.save saves, else asked about when the project or the page is left; sequenceEditor.view: how the sequence’s tab looks at the scene — lockCameraCuts, letterbox, aspect, safeFrames, each off at first: levelSequence.lockCameraCuts, levelSequence.letterbox, levelSequence.safeFrames), the selection, play mode, the transform tool, and how the viewport is looked at (view: display mode, game view, immersive, maximized, following, the piloted actor, the actors it isolates or hides, the show flags, the lens), and whether the editor has finished starting (starting: null once its start screen has left and it shows itself; while it starts, what it waits for — on: "project" (the last project reopened), "engine" (the engine prepared, a project or none) or "scene" (the scene it reopens on drawn), with the step the engine’s preparation or the scene’s world is at and that step’s count, completed of total, where the engine counts it; wayOut: true once the start screen has stood a while and offers to show the editor at once, which editor.showNow does).',
    input: z.object({}),
    risk: 'read',
    run: () => {
      const { project } = useProjectStore.getState()
      const levelState = useLevelStore.getState()
      const editor = useEditorStore.getState()
      return {
        starting: editorStarting(),
        project: project ? { id: project.id, name: project.name } : null,
        level: levelState.level
          ? {
              path: levelState.path,
              name: levelState.level.name,
              actors: levelState.level.actors.length,
              unsaved: isLevelDirty(levelState),
            }
          : null,
        documents: openDocuments().map(tab => ({ ...tab, unsaved: holdsUnsavedWork(tab) })),
        sequenceEditor: {
          trail: sequenceEditorTrail().trail,
          ...shownSequenceSaid(),
          ...sequenceEditorUnsaved(),
          view: sequenceViewSaid(),
        },
        selection: levelState.selection,
        mode: editor.mode,
        play: editor.play,
        tool: {
          mode: editor.gizmoMode,
          space: editor.gizmoSpace,
          snapping: editor.snapping,
          snaps: editor.snaps,
          snapSteps: editor.snapSteps,
          navigating: editor.navigating,
        },
        view: {
          displayMode: editor.displayMode,
          gameView: editor.gameView,
          immersive: editor.immersive,
          maximized: isMaximized(),
          following: editor.following,
          piloting: editor.piloting,
          projection: editor.projection,
          ...isolationReport(editor.isolation),
          showFlags: editor.showFlags,
          lens: editor.lens,
        },
      }
    },
  }),
  defineAction({
    name: 'editor.showNow',
    title: 'editorStart.showEditor',
    description:
      'Shows the editor at once while it starts (editor.state starting not null), as its start screen’s "Show the editor" does once it has stood a while (starting.wayOut): the start screen leaves for good, and what still loads goes on. Nothing to do once the editor has started, nor before the last project’s reopening is known while wayOut is false (starting stays not null). A reopening still unknown once the screen has stood long (wayOut true, starting.on project) is taken as stuck: the editor shows its start page, with project.open and project.create, until a project opens. Returns starting, null from then on.',
    input: z.object({}),
    risk: 'read',
    run: () => {
      showEditorNow()
      return { starting: editorStarting() }
    },
  }),
  defineAction({
    name: 'editor.readLog',
    title: 'actions.editor.readLog',
    description:
      'Returns the last entries of the Output Log, oldest first: script logs and errors from play mode, and every action an agent ran. level: info, warn or error; topic: game (what scripts say), assistant (what agents ran), document, library, import, project or shell. detail, when present, is what broke under the text (a stack, the errors after the first).',
    input: z.object({
      last: z.number().int().min(1).max(500).default(50),
      level: z.enum(LOG_LEVELS).optional(),
      topic: z.enum(LOG_TOPICS).optional(),
    }),
    risk: 'read',
    run: ({ last, level, topic }) =>
      useLogStore
        .getState()
        // Newest first in the store, as the panel draws it; an agent reads a story forwards.
        .entries.filter(e => (!level || e.level === level) && (!topic || e.topic === topic))
        .slice(0, last)
        .reverse()
        .map(({ at, level: l, topic: subject, source, text, detail }) => ({
          at,
          level: l,
          topic: subject,
          source,
          text,
          ...(detail !== undefined && { detail }),
        })),
  }),
  defineAction({
    name: 'editor.clearLog',
    title: 'actions.editor.clearLog',
    description: 'Empties the Output Log.',
    input: z.object({}),
    risk: 'read',
    run: () => clearLog(),
  }),
  defineAction({
    name: 'editor.showPanel',
    title: 'actions.editor.showPanel',
    description: `Shows a panel of the editor: ${PANEL_IDS.join(', ')}. A mode's own panel (landscape) switches to that mode first. Each tab in front keeps the panels it uses: ${panelsByTab()}; a panel the tab in front does not use is refused (editor.showDocument brings another tab forward), and so is every panel while the editor is loading (editor.state says when it is done). Answers once the panel is shown.`,
    input: z.object({ panel: z.enum(PANEL_IDS) }),
    risk: 'read',
    run: ({ panel }) => {
      // `revealPanel` skips quietly while the editor loads, for the actions that show a panel on
      // the side; asked for alone, a panel not shown is a refusal.
      const refusal = panelRefusal(panel)
      if (refusal) throw new Error(refusal)
      return revealPanel(panel)
    },
  }),
  defineAction({
    name: 'editor.showDocument',
    title: 'actions.editor.showDocument',
    description:
      'Brings an open tab of the centre to the front, as a click on it does: "level" (or the open scene’s path) for the level’s viewport, else the project path of the file the tab holds — a script, an interface, a material, a sequence (its own view: of the open scene’s world, or of a stage of its own). The tab in front decides what other actions reach: the panels offered (editor.showPanel), the viewport modes (editor.setMode, the level only), the file an action without path acts on; a sequence’s tab showing its own stage keeps the scene’s own commands (level.*, terrain.*, foliage.*, the view’s edits) from the scene behind it, which it does not show, and places its actors as the sequence’s own (levelSequence.spawn). Opens nothing: a file with no tab opens with files.open. Returns the kind and path of the tab now in front.',
    input: z.object({ path: TabPath }),
    risk: 'read',
    run: ({ path }) => {
      const shown = showOpenDocument(normalizePath(path))
      if (shown) return shown
      throw new Error(`No open tab holds ${path}; files.open opens a file. ${openTabsSaid()}`)
    },
  }),
  defineAction({
    name: 'editor.listRecentDocuments',
    title: 'actions.editor.listRecentDocuments',
    description: `The documents last opened in the open project, most recent first, at most ${RECENT_DOCUMENTS}: what the centre shows above the template library while no document is open. Each is { kind, path, title }: kind is the tab it opened in (as editor.state's documents), path its project path, title its tab's name. Opened again in that view by code.open for kind code (files.open would choose the file's own editor), model.open for kind model, files.open for the rest. A document counts as opened when a tab is laid down for it, whoever laid it, or a scene is opened in the scene's tab; a model or an avatar only once its file is read, so one that cannot be read does not count; never the scene a project opens on, nor a tab only brought forward. A file is listed once, under the view it was last opened in; one renamed or moved in the editor is listed where it went, one deleted or gone to the trash leaves the list; one whose file is not in the project is not listed. Reading changes nothing. Kept in this browser, per project.`,
    input: z.object({}),
    risk: 'read',
    unavailable: noProject,
    run: async () => {
      const { project } = useProjectStore.getState()
      if (!project) return []
      const documents = await recentDocumentsIn(projectFs(), project.id)
      return documents.map(held => ({ ...held, title: fileTitleOf(held.path) }))
    },
  }),
  defineAction({
    name: 'editor.closeDocument',
    title: 'actions.editor.closeDocument',
    description:
      'Closes an open tab of the centre, as its cross does: "level" (or the open scene’s path) for the level’s viewport, which closes the scene — a sequence’s tab stays, showing a stage of its own —, else the project path of the file the tab holds. Closing the sequence’s tab ends the Sequence editor’s trail: every sequence on it holding unsaved work is settled with it, in one round at its turn — a person asked about each, a Cancel keeping the tab and the trail alike. The file stays in the project. kind picks one view of a file open in two tabs (a control map as a form and, kind code, as text), its edits apart from the other’s; without it every tab holding the file closes. Two views of one file both holding unsaved work, among the tabs to close (others: true included), are refused: close one view at a time, passing kind. others: true closes every other tab instead — { path: "level", others: true } leaves only the level. A tab holding unsaved work is never closed silently: the tabs close one after another, a person asked about each at its turn, a Cancel stopping the run there; an agent passes saveFirst (saved as ⌘S saves, then closed; a picture that is not a PNG goes to a PNG beside it, and closed reports the PNG) or discardUnsaved (the edits are dropped), else the call is refused with the list, the trail’s included, and nothing closes; a save that does not write, or new work landing during it, stops the run, refused with why, what closed before and what stays open. It waits its turn behind any question about unsaved work on screen — one at a time — while a refusal needing no wait answers at once. A tab no longer open by its turn (closed or moved meanwhile) is left alone, said in notes, saved if a save of this call had written it. Returns closed and open ({ kind, path, title }).',
    input: LeavingAnswer.extend({
      path: TabPath,
      kind: DocumentKind.optional().describe(
        'The view to close when the file is open in two tabs; else every tab holding it',
      ),
      others: z
        .boolean()
        .default(false)
        .describe('Close every other tab instead, keeping the tab(s) named'),
    }),
    risk: 'files',
    run: async ({ path, kind, others, ...answer }, source) => {
      const named = tabsHolding(normalizePath(path)).filter(
        id => !kind || documentIdParts(id)?.kind === kind,
      )
      if (named.length === 0)
        throw new Error(`No open tab holds ${path}${kind ? ` as ${kind}` : ''}. ${openTabsSaid()}`)
      const closing = others ? otherTabs(named) : named
      // A person answers each view's question, and the cross names its view.
      if (!isPersonSource(source)) refuseUnsavedViews(closing)
      // The trail ends with the sequence's tab: settled with it in one round, a Cancel there
      // keeping the tab and the trail alike.
      const endsTrail = (id: string) =>
        shownSequence() !== null && isSequenceTab(id) ? onTrail : null
      const { closed, notes, cancelled } = await closeTabs(closing, source, answer, endsTrail)
      return {
        closed,
        open: openDocuments(),
        ...(notes.length && { notes }),
        ...(cancelled && KEPT),
      }
    },
  }),
  defineAction({
    name: 'editor.setMode',
    title: 'actions.editor.setMode',
    description: `Switches the viewport mode, as the mode dropdown of the viewport’s snap bar does: in a scene's tab select (pick and move actors), landscape (the Landscape panel on the left; a left drag on a terrain sculpts or paints with the armed brush, see terrain.setBrush; refused while the project switches the terrain module off) or foliage (the Foliage panel on the left; a left drag paints, erases or selects foliage instances with the armed tool, see foliage.setTool; while the project switches the foliage module off it holds the terrain's grass alone, and it is refused once the terrain is off too); in a model's tab (model.open) select (its mesh: its objects, their materials and shapes), skeleton (its bones: the Outliner lists them, a bone's transform is its rest pose), animation (its motions: the Motions panel on the left, the transport under the view, the retarget in Details; character.preview) or sculpt; an avatar's tab has select alone. section picks which of the mode’s tools the viewport’s tool column shows, as the dropdown’s rows under each such mode do. The modes in sections, each section with the tools it shows: ${SECTIONS_SAID}. Without it the column shows the section shown last; arming a tool of another section shows that one. A section that hides or greys the tool in hand arms its first tool the level lets work (the column greys the others), as a click on it does, or puts every tool down when none can, so a drag never works with a tool the column hides or greys; a tool of no section (Select) stays in hand. Every tool stays armable by its action whatever the section. A mode the tab in front does not offer is refused, saying which it offers: landscape and foliage work in the level’s viewport, which editor.showDocument { path: "level" } brings forward. Select is always taken. Returns { mode } and, for a mode with sections, the section shown.`,
    input: z
      .object({ mode: EditorModeSchema, section: z.enum(SECTION_IDS).optional() })
      .superRefine(({ mode, section }, context) => {
        if (section === undefined) return
        const ids = MODE_SECTIONS[mode]?.list.map(one => one.id) ?? []
        if (!ids.includes(section))
          context.addIssue({
            code: 'custom',
            path: ['section'],
            message: ids.length
              ? `The ${mode} mode's sections are ${ids.join(', ')}`
              : `The ${mode} mode has no sections`,
          })
      }),
    risk: 'read',
    // A mode of a module the project switched off (Landscape: the terrain) is refused, said so.
    module: ({ mode }) => [moduleOfMode(mode)],
    run: ({ mode, section }, source) => {
      // Refused rather than answered while nothing on screen changes, as ADS refuses a scene tool
      // off a scene: each tab works in its own modes, a scene's in the level's tab.
      const front = useFrontDocument.getState().id
      const kind = frontKind()
      const modules = projectModules()
      const offered = modesOf(kind, modules)
      if (!offered.includes(mode)) {
        const held = front ? documentOf(front)?.path : undefined
        const scene = modesOf('level', modules).includes(mode)
        throw new Error(
          `The ${mode} mode is not one of ${held ?? 'the tab in front'}'s (${offered.join(', ')})${scene ? ': it works in the level\'s viewport, which editor.showDocument { path: "level" } brings forward, then send this again' : ''}`,
        )
      }
      // Before the mode: the column comes up on the section asked for, never on the last one.
      if (section !== undefined) showSection(mode, section)
      useEditorStore.setState({ mode })
      // A brush works on the ground or the surface, not an actor: no handles stay up.
      if (BRUSH_MODES.has(mode)) selectActors([])
      if (kind === 'model') keepToModelMode(mode)
      // Its panels follow on their own (`followModes`): Landscape comes up with the mode, and
      // goes with it, leaving Place Actors in its half.
      // The tool in hand follows the section chosen: never one the column hides.
      if (section !== undefined) armShownSection(mode, section, source)
      const shown = sectionShown(mode)(useToolSections.getState())
      return shown === undefined ? { mode } : { mode, section: shown }
    },
  }),
]
