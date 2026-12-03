import { z } from 'zod'
import { create } from 'zustand'
import type { GizmoMode, GizmoSpace } from '@/engine/viewport'
import { DEFAULT_PANE_VIEWS, type PaneView } from '@/engine/paneView'
import { DEFAULT_SNAP_STEPS, type Snaps, type SnapSteps } from '@/features/viewport/snapping'
import type { DisplayMode } from '@/features/viewport/displayModes'
import { DEFAULT_SHOW_FLAGS, type ShowFlags } from '@/features/viewport/showFlags'
import { NOTHING_ISOLATED, type Isolation } from '@/engines/scene/isolation'

/** The editor's own state: tools, play mode and the Output Log. Nothing here is saved in a project. */

/**
 * The HLOD stage an eye shows (`EditorState.hlodView`): its level, its row, and the actor whose
 * stand-in it shows alone — none for the scene's eyes, which force the level everywhere.
 */
export type HlodView = { level: number; stage: number | null; actor: string | null }

/** No stage shown: each level where its distance puts it. */
export const NO_HLOD_VIEW: HlodView = { level: -1, stage: null, actor: null }

/** AI Desktop Studio's three levels. An agent's line or a game's is `info` about its topic. */
export type LogLevel = 'info' | 'warn' | 'error'

export const LOG_LEVELS: readonly LogLevel[] = ['info', 'warn', 'error']

/**
 * What a line is about, so the Output Log reads by subject as ADS's journal does: ADS's topics,
 * plus `game`, what a running game says.
 */
export type LogTopic =
  'document' | 'library' | 'import' | 'project' | 'generation' | 'game' | 'assistant' | 'shell'

export const LOG_TOPICS: readonly LogTopic[] = [
  'document',
  'library',
  'import',
  'project',
  'generation',
  'game',
  'assistant',
  'shell',
]

/** A line: what happened in `text`, and what broke under it in `detail`, as in ADS's journal. */
export type LogEntry = {
  id: number
  at: number
  level: LogLevel
  topic: LogTopic
  /** Who wrote it: a part of the editor (`engine`, `content`) or the action that failed. */
  source: string
  text: string
  detail?: string
  /** A file of the project the line is about, which it offers to show: a press, never a jump. */
  reveal?: string
  /**
   * Raised as a toast though nothing failed: what a person pressed and is waiting on, ending out of
   * sight. Not for an agent's work, nor for what ends by itself minutes later.
   */
  announce?: boolean
}

/** What writers pass: ADS's levels, and `warning`, the editor's first name for `warn`. */
type LogWriteLevel = LogLevel | 'warning'

/**
 * The editor modes. A scene's: selecting and moving actors, sculpting and painting the landscape,
 * painting foliage. A model's: its mesh (select), its skeleton's bones, its motions, sculpting
 * its geometry. Each tab offers its own (`documentModes.ts`).
 */
export const EditorModeSchema = z.enum([
  'select',
  'landscape',
  'foliage',
  'skeleton',
  'animation',
  'sculpt',
])
export type EditorMode = z.infer<typeof EditorModeSchema>
export const EDITOR_MODES = EditorModeSchema.options
export type BridgeState = 'disabled' | 'off' | 'connecting' | 'connected'

type EditorState = {
  /** The viewport's mode (the toolbar's leftmost dropdown, `editor.setMode`). */
  mode: EditorMode
  gizmoMode: GizmoMode
  gizmoSpace: GizmoSpace
  /** The master switch of the snaps (`scene.snap`): on, the handles snap by what `snaps` arms. */
  snapping: boolean
  /** Which of the three snaps the master arms, kept while it is off. */
  snaps: Snaps
  /** How coarse each snap is: metres, degrees, ratio. For this visit only, like the rest. */
  snapSteps: SnapSteps
  gridVisible: boolean
  /** How the viewport draws its surfaces: the studio's display modes (`viewport.setViewMode`). */
  displayMode: DisplayMode
  /** The engine's statistics panel over the viewport. */
  engineStats: boolean
  /** The engine's frame profiling. */
  engineDebug: boolean
  /** One of the engine's debug views (`engine.debug { view }`), drawn over the display mode. */
  diagnosticView: string | null
  /** Four views instead of one — top, front, left, and the one being flown (`scene.quad`). Kept
   *  for the visit, as ADS keeps it: a way of looking at the level, never part of it. */
  quad: boolean
  /** What each of the four views shows. Only a free one turns — see `PaneView`. */
  panes: readonly PaneView[]
  /** `editing`, or a game running over the viewport. */
  play: 'editing' | 'playing'
  /** The running game is paused (`play.pause`, a script's `game.pause()`): Play resumes it. */
  playPaused: boolean
  /**
   * The scene's Ambient Sounds heard in the viewport while editing, from its camera — Real-time
   * audio, off by default (`sound.setRealtime`).
   */
  realtimeAudio: boolean
  /**
   * Realtime: the viewport plays the models' animations live while editing; off by default, each
   * holds its pose, as an editor's view stands still until asked (`viewport.setRealtime`).
   */
  realtime: boolean
  /**
   * What the VIEWPORT hides over the level — AI Desktop Studio's isolation: actors hidden by hand
   * (`scene.hide`) and an isolation (`scene.isolate`). A way of looking, never the document: no
   * undo, no save, and leaving it gives back exactly what the level declares (`isolation.ts`).
   */
  isolation: Isolation
  /** Game View (`scene.gameView`): the view without the grid, the icons and the handles. */
  gameView: boolean
  /**
   * The HLOD stage the edit view shows (`viewport.showHlodLevel`): a level wherever the view
   * reaches — 0 the objects, n level n's stand-ins, -1 each where its distance puts it — or one
   * actor's stand-in alone; and the row that asked, the one eye lit — two rows may show one level.
   * A way of looking, for the visit: never saved, let go when a scene opens or a game starts.
   */
  hlodView: HlodView
  /** Immersive View (`scene.immersive`): the level viewport over the whole window. */
  immersive: boolean
  /** ADS's « Suivre la sélection » (`scene.frameFollow`): the view travels with what is chosen. */
  following: boolean
  /** Pilot (`scene.pilot`): the actor the editor camera carries, or none. */
  piloting: string | null
  /** ADS's « Projection » (`scene.projection`): how the main view draws, for the visit. */
  projection: 'perspective' | 'orthographic'
  /** The show flags the view honours beyond the grid and the statistics (`showFlags.ts`). */
  showFlags: ShowFlags
  /**
   * The editor camera's lens: the viewport's field of view (vertical degrees) and near
   * clip plane (metres); `null` keeps the engine's own. For the visit, like the rest.
   */
  lens: { fov: number | null; near: number | null }
  /** The running game's errors, first one first: what the snap bar's warning button counts. */
  faults: readonly string[]
  /** The viewport's walk mode (`scene.navigate`) is on: the Navigate tool is the armed one. */
  navigating: boolean
  /** The fly speed the wheel set in flight, or `null` while nothing has moved it this visit. */
  flySpeed: number | null
  /** Whether an AI agent is connected through the MCP bridge; `disabled` when this page does not
   *  look for one (the published site, before « Connecter Claude »). */
  bridge: BridgeState
  /** The last thing an agent did, shown in the status bar for a few seconds. */
  agentActivity: string | null
}

const LOG_LIMIT = 500

export const useEditorStore = create<EditorState>(() => ({
  mode: 'select',
  gizmoMode: 'translate',
  gizmoSpace: 'world',
  snapping: false,
  // The surface snap waits for its own switch: M arming it too would lay every moved prop on
  // the floor for someone who only asked for even steps.
  snaps: { surface: false, translate: true, rotate: true, scale: true },
  snapSteps: DEFAULT_SNAP_STEPS,
  gridVisible: true,
  displayMode: 'shaded',
  engineStats: false,
  engineDebug: false,
  diagnosticView: null,
  quad: false,
  panes: DEFAULT_PANE_VIEWS,
  play: 'editing',
  playPaused: false,
  realtimeAudio: false,
  realtime: false,
  isolation: NOTHING_ISOLATED,
  gameView: false,
  hlodView: NO_HLOD_VIEW,
  immersive: false,
  following: false,
  piloting: null,
  projection: 'perspective',
  showFlags: DEFAULT_SHOW_FLAGS,
  lens: { fov: null, near: null },
  faults: [],
  navigating: false,
  flySpeed: null,
  bridge: 'off',
  agentActivity: null,
}))

type LogState = {
  /** The Output Log, newest first. */
  entries: LogEntry[]
  /** The failures the toasts show and nobody has dismissed yet, newest first. */
  unread: LogEntry[]
  /** How many of `entries` are failures, what the status line says: kept, not recounted. */
  failures: number
}

/**
 * The ways of looking that name actors put back: what isolates, hides, follows or pilots them
 * means nothing once the document they were in is read again (their ids are new). `whole` also
 * puts back the projection and the HLOD view, as a document just opened shows all of itself.
 */
export function resetLooking(whole = false): void {
  const { isolation, following, piloting, projection, hlodView } = useEditorStore.getState()
  const named = isolation !== NOTHING_ISOLATED || following || piloting !== null
  const wide = whole && (projection !== 'perspective' || hlodView !== NO_HLOD_VIEW)
  if (!named && !wide) return
  useEditorStore.setState({
    isolation: NOTHING_ISOLATED,
    following: false,
    piloting: null,
    ...(whole ? { projection: 'perspective', hlodView: NO_HLOD_VIEW } : {}),
  })
}

/**
 * The Output Log, in a store of its own: inside the editor's, a game logging every frame asked
 * every panel watching a tool or a toggle about each line, and the status line recounted 500.
 */
export const useLogStore = create<LogState>(() => ({ entries: [], unread: [], failures: 0 }))

let nextLogId = 1

const LEVEL_OF: Record<LogWriteLevel, LogLevel> = {
  info: 'info',
  warn: 'warn',
  warning: 'warn',
  error: 'error',
}

/**
 * A writer's source, or the domain of the action it names (`level.addActor` → `level`), read as a
 * topic the way ADS files its scopes: what the reader acts on, the level or the project.
 */
const TOPIC_OF_SOURCE: Partial<Record<string, LogTopic>> = {
  level: 'document',
  gui: 'document',
  viewport: 'document',
  engine: 'document',
  terrain: 'document',
  script: 'document',
  code: 'document',
  content: 'library',
  files: 'library',
  cloud: 'library',
  compile: 'import',
  generator: 'generation',
  models: 'generation',
  jobs: 'generation',
  job: 'generation',
  accounts: 'generation',
  project: 'project',
  export: 'project',
  play: 'game',
  game: 'game',
  mcp: 'assistant',
  webmcp: 'assistant',
}

const topicOf = (source: string): LogTopic =>
  TOPIC_OF_SOURCE[source.split(/[ .]/, 1)[0] ?? ''] ?? 'shell'

/**
 * How many failures stand in the corner at once, as in ADS: a burst is one thing going wrong many
 * times, and past three the toasts would cover the work they report on.
 */
const TOAST_LIMIT = 3

/**
 * Every failure, except what a running game's scripts throw (`gameLog`): those already stand on
 * the viewport's bar (`faults`), and a script throwing every frame would bury the corner. And what
 * a writer asks to `announce`.
 */
const isToastWorthy = (entry: LogEntry): boolean =>
  entry.announce === true || (entry.level === 'error' && entry.source !== 'game')

const failing = (entry: LogEntry | undefined): number => (entry?.level === 'error' ? 1 : 0)

/**
 * A text on several lines is a message and what follows it — compile errors, a stack — so its
 * first line is the message the log holds, and the rest joins the detail.
 */
function splitMessage(text: string): { message: string; rest: string } {
  const [message = '', ...rest] = text.split('\n')
  return { message, rest: rest.join('\n') }
}

/** Writes one line: `text`'s first line, the rest in the detail (`splitMessage`). */
export function writeLog(
  level: LogWriteLevel,
  source: string,
  text: string,
  options: { detail?: string; reveal?: string; announce?: boolean } = {},
): void {
  const { message, rest } = splitMessage(text)
  const detail = [rest, options.detail ?? ''].filter(Boolean).join('\n')
  const entry: LogEntry = {
    id: nextLogId++,
    at: Date.now(),
    level: LEVEL_OF[level],
    topic: topicOf(source),
    source,
    text: message,
    ...(detail !== '' && { detail }),
    ...(options.reveal !== undefined && { reveal: options.reveal }),
    ...(options.announce === true && { announce: true }),
  }
  useLogStore.setState(state => {
    const entries = [entry, ...state.entries]
    const dropped = entries.length > LOG_LIMIT ? entries.pop() : undefined
    return {
      entries,
      failures: state.failures + failing(entry) - failing(dropped),
      ...(isToastWorthy(entry) && { unread: [entry, ...state.unread].slice(0, TOAST_LIMIT) }),
    }
  })
}

/**
 * Writes one line, unless the log already holds it under the same level and source (its first
 * line, as `writeLog` keeps it): a fact every view of a page would say again is read once, and
 * said again once the log no longer holds it — cleared, or pushed out past its limit.
 */
export function writeLogOnce(level: LogWriteLevel, source: string, text: string): void {
  const { message } = splitMessage(text)
  const held = useLogStore
    .getState()
    .entries.some(
      entry => entry.level === LEVEL_OF[level] && entry.source === source && entry.text === message,
    )
  if (!held) writeLog(level, source, text)
}

export function clearLog(): void {
  useLogStore.setState({ entries: [], unread: [], failures: 0 })
}

export function dismissLog(id: number): void {
  useLogStore.setState(state => ({ unread: state.unread.filter(entry => entry.id !== id) }))
}

export function dismissAllLog(): void {
  useLogStore.setState({ unread: [] })
}
