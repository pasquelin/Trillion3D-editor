import { z } from 'zod'
import { isolationReport } from '@/features/viewport/levelIsolation'
import { isMaximized } from '@/features/shell/maximize'
import { allActions, defineAction, type ActionDef } from '@/core/actions/registry'
import {
  clearLog,
  EditorModeSchema,
  LOG_LEVELS,
  LOG_TOPICS,
  useEditorStore,
  useLogStore,
} from '@/stores/editor'
import { isLevelDirty, selectActors, useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { meets, PANEL_IDS, panelsByTab, panelStateOf, revealPanel } from '@/features/shell/panels'
import {
  documentOf,
  openDocumentIds,
  showOpenDocument,
  useFrontDocument,
} from '@/features/shell/documents'
import { i18n } from '@/i18n/i18n'
import { normalizePath } from '@/vfs/types'
import { isSupportedLanguage } from '@shared/i18n/languages'

/** The engine's site: its course and guides, the API reference, examples and a sandbox. */
const SITE = 'https://www.trillion3d.com'
const HELP_PAGES = ['learn', 'api', 'examples', 'sandbox'] satisfies string[]

/**
 * A page of the site in the editor's language: `#/<language>/<area>/<entry>`. The site speaks the
 * same fifteen languages; English for the pseudo-locale.
 */
export const helpUrl = (page: string, topic?: string) =>
  `${SITE}/#/${isSupportedLanguage(i18n.language) ? i18n.language : 'en'}/${page}${topic ? `/${encodeURIComponent(topic)}` : ''}`

/** The editor itself: what it can do, what it shows, what it said. */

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
      'What the editor shows now: the open project and scene, unsaved changes, the selection, play mode, the transform tool, and how the viewport is looked at (view: display mode, game view, immersive, maximized, following, the piloted actor, the actors it isolates or hides, the show flags, the lens).',
    input: z.object({}),
    risk: 'read',
    run: () => {
      const { project } = useProjectStore.getState()
      const levelState = useLevelStore.getState()
      const editor = useEditorStore.getState()
      return {
        project: project ? { id: project.id, name: project.name } : null,
        level: levelState.level
          ? {
              path: levelState.path,
              name: levelState.level.name,
              actors: levelState.level.actors.length,
              unsaved: isLevelDirty(levelState),
            }
          : null,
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
    description: `Shows a panel of the editor: ${PANEL_IDS.join(', ')}. A mode's own panel (landscape) switches to that mode first. Each tab in front keeps the panels it uses: ${panelsByTab()}; a panel the tab in front does not use is refused (editor.showDocument brings another tab forward). Answers once the panel is shown.`,
    input: z.object({ panel: z.enum(PANEL_IDS) }),
    risk: 'read',
    run: ({ panel }) => revealPanel(panel),
  }),
  defineAction({
    name: 'editor.showDocument',
    title: 'actions.editor.showDocument',
    description:
      'Brings an open tab of the centre to the front, as a click on it does: "level" (or the open scene’s path) for the level’s viewport, else the project path of the file the tab holds — a script, an interface, a material, a sequence. The tab in front decides what other actions reach: the panels offered (editor.showPanel), the viewport modes (editor.setMode, the level only), the file an action without path acts on. Opens nothing: a file with no tab opens with files.open. Returns the kind and path of the tab now in front.',
    input: z.object({
      path: z
        .string()
        .min(1)
        .describe('"level", or the path of the file an open tab holds, e.g. "Materials/Rock.mtlx"'),
    }),
    risk: 'read',
    run: ({ path }) => {
      const shown = showOpenDocument(path === 'level' ? path : normalizePath(path))
      if (shown) return shown
      const open = openDocumentIds().flatMap(id => documentOf(id)?.path ?? [])
      throw new Error(
        `No open tab holds ${path}; files.open opens a file. ${open.length ? `The open tabs hold: ${open.join(', ')}` : 'No tab is open'}`,
      )
    },
  }),
  defineAction({
    name: 'editor.setMode',
    title: 'actions.editor.setMode',
    description:
      'Switches the viewport mode, as the mode dropdown of the viewport’s snap bar does: select (pick and move actors), landscape (the Landscape panel on the left; a left drag on a terrain sculpts or paints with the armed brush, see terrain.setBrush) or foliage (the Foliage panel on the left; a left drag paints, erases or selects foliage instances with the armed tool, see foliage.setTool). Landscape and foliage work in the level’s viewport: refused while another tab is in front, which editor.showDocument { path: "level" } changes. Select is always taken.',
    input: z.object({ mode: EditorModeSchema }),
    risk: 'read',
    run: ({ mode }) => {
      // Refused rather than answered while nothing on screen changes, as ADS refuses a scene tool
      // off a scene: the mode's panel and brush live in the level's tab, hidden behind this one.
      if (mode !== 'select' && !meets('levelDocument', panelStateOf())) {
        const front = useFrontDocument.getState().id
        const held = front ? documentOf(front)?.path : undefined
        throw new Error(
          `The ${mode} mode works in the level's viewport, hidden while ${held ?? 'another tab'} is in front: editor.showDocument { path: "level" } brings the level forward, then send this again`,
        )
      }
      useEditorStore.setState({ mode })
      // The handles belong to Select mode: a brush works on the ground, not an actor.
      if (mode !== 'select') selectActors([])
      // Its panels follow on their own (`followModes`): Landscape comes up with the mode, and
      // goes with it, leaving Place Actors in its half.
      return { mode }
    },
  }),
]
