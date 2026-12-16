/**
 * The bridge's two faces, and the wire between the editor and it.
 *
 *   agent ──MCP──▶ bridge ──WebSocket──▶ editor page ──runAction──▶ action registry
 *
 * MCP side (agents): Streamable HTTP, stateless, at `http://127.0.0.1:5198/mcp` (`pnpm bridge`),
 * or stdio (`pnpm mcp`, spawned by the agent). `tools/list` is the connected editor's catalogue
 * (cached on disk for when no editor is open) plus the bridge's own `bridge_*` tools.
 *
 * Editor side: one WebSocket at `ws://127.0.0.1:5198/editor`, JSON text messages, Origin checked.
 * One editor at a time: a newer page's `hello` replaces the older one, closed with 4000, unless
 * the newer page is hidden (a background tab reloading): that one is closed with 4002 and waits
 * until it is shown. A page tells its visibility in `editor.visible`.
 *
 *   editor → bridge
 *     hello  { protocol, tools, editor: { version, project, visible } }  first message, required
 *     tools  { tools }                     the catalogue changed
 *     editor { editor }                    the open project or the page's visibility changed
 *     result { id, result: {ok:true,data} | {ok:false,error} }   the answer to one `call`
 *     compile { jobId, source, options }   compile the uploaded files (see below)
 *     compileCancel { jobId }
 *     ping / pong
 *   bridge → editor
 *     welcome { bridge: { version }, session, compiler: { available, version, reason } }
 *     call    { id, action, input }        run `runAction(action, input, 'mcp')`, answer `result`
 *     compileProgress { jobId, phase, ratio, completed, total }
 *     compileLog      { jobId, level, text }        a warning or a note of the compiler
 *     compileDone     { jobId, files: [{path, size}], manifest, triangles, ms }
 *     compileFailed   { jobId, error, cancelled }
 *     ping / pong                          either side may ping; the other answers pong
 *
 * Model compilation (the native `trillion3d-compiler`): the page uploads the source files with
 * `PUT /compile/<jobId>/source/<path>`, sends `compile`, follows the events, downloads each file
 * of `compileDone` with `GET /compile/<jobId>/output/<path>`, then `DELETE /compile/<jobId>`.
 * Those requests carry `Authorization: Bearer <session>` and the editor's Origin (CORS).
 * Jobs run one at a time; a page that goes away cancels its jobs.
 *
 * The bridge also pings at the WebSocket level; browsers answer those by themselves.
 *
 * Both sides import this very file (the bridge through Node's type stripping): erasable syntax
 * only, no DOM, and imports by relative path with their `.ts` — Node knows no `@shared` alias.
 */

import { isPlainRecord, messageOf } from '../shared/guards.ts'

export const PROTOCOL_VERSION = 1
export const BRIDGE_PORT = 5198
export const EDITOR_PATH = '/editor'
export const MCP_PATH = '/mcp'
export const STATUS_PATH = '/status'
/** `PUT /compile/<job>/source/<path>`, `GET /compile/<job>/output/<path>`, `DELETE /compile/<job>`. */
export const COMPILE_PATH = '/compile'
/** The port the editor's dev and preview servers listen on, unless `T3D_PORT` names another. */
export const EDITOR_PORT = 5199
/** Where an agent is told to open the editor (`pnpm dev`) served on `port`. */
export const editorUrlAt = (port: number) => `http://localhost:${port}`
export const EDITOR_URL = editorUrlAt(EDITOR_PORT)

/** A setting read from the environment (`T3D_CALL_TIMEOUT_MS`…): a positive number, or `fallback`. */
export const positiveNumber = (value: string | undefined, fallback: number) => {
  const parsed = Number(value)
  return value && Number.isFinite(parsed) && parsed > 0 ? parsed : fallback
}

/** A port read from the environment (`T3D_PORT`, `T3D_BRIDGE_PORT`): a whole 1–65535, or `fallback`. */
export const portNumber = (value: string | undefined, fallback: number) => {
  const parsed = Number(value)
  return value && Number.isInteger(parsed) && parsed >= 1 && parsed <= 65535 ? parsed : fallback
}

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]'])

/** A host name of this machine: where `pnpm dev` serves the editor, on whatever port. */
export const isLoopbackHost = (hostname: string) =>
  LOOPBACK.has(hostname) || hostname.endsWith('.localhost')

/**
 * How long the bridge holds an agent's call for the editor's answer, at the least:
 * `T3D_CALL_TIMEOUT_MS` may raise it, never lower it under the waits below.
 */
export const CALL_TIMEOUT_MS = 60_000
/**
 * The longest an action holds an agent's call on a wait — a compile, a task, a generation: ten
 * seconds under the bridge's own ceiling, so its answer lands before the call is given up.
 */
export const CALL_WAIT_SECONDS = CALL_TIMEOUT_MS / 1000 - 10

/** A newer editor took the bridge: the older page stays off until it is used again. */
export const CLOSE_REPLACED = 4000
/** The editor spoke something the bridge cannot read (a different protocol version). */
export const CLOSE_PROTOCOL = 4001
/** A page in the background asked while another is connected: it waits until it is shown. */
export const CLOSE_STANDBY = 4002

/** One action as MCP publishes it (`toolDescriptors()` in `core/actions/registry.ts`). */
export type WireTool = {
  /** `level_addActor`: MCP names allow `[a-zA-Z0-9_-]` only. */
  name: string
  /** `level.addActor`: what the editor runs. */
  action: string
  description: string
  inputSchema: Record<string, unknown>
  annotations: {
    readOnlyHint: boolean
    destructiveHint: boolean
    idempotentHint: boolean
    /** It reaches a paid cloud — a generation (`credits`). */
    openWorldHint: boolean
  }
}

export type EditorInfo = {
  version: string
  /** The open project's name, null when none is open. */
  project: string | null
  /** Whether the page is shown: a hidden tab neither draws nor takes the bridge from another. */
  visible: boolean
}

export type WireResult = { ok: true; data: unknown } | { ok: false; error: string }

/** The native model compiler the bridge runs, as it found it. */
export type CompilerInfo = { available: boolean; version: string | null; reason: string | null }

/** A file the compiler wrote, relative to the model's folder (`native/full/manifest.json`). */
export type CompiledFile = { path: string; size: number }

export type CompileLogLevel = 'info' | 'warning' | 'error'

/** Editor → bridge. */
export type EditorMessage =
  | { type: 'hello'; protocol: number; tools: WireTool[]; editor: EditorInfo }
  | { type: 'tools'; tools: WireTool[] }
  | { type: 'editor'; editor: EditorInfo }
  | { type: 'result'; id: string; result: WireResult }
  /** The job's files are uploaded: compile `source` (a path among them) with `options`. */
  | { type: 'compile'; jobId: string; source: string; options: Record<string, unknown> }
  | { type: 'compileCancel'; jobId: string }
  | { type: 'ping' }
  | { type: 'pong' }

/** Bridge → editor. */
export type BridgeMessage =
  /** `session` authorises this page's `/compile` requests (`Authorization: Bearer …`). */
  | { type: 'welcome'; bridge: { version: string }; session: string; compiler: CompilerInfo }
  | { type: 'call'; id: string; action: string; input: unknown }
  | {
      type: 'compileProgress'
      jobId: string
      phase: string
      /** The whole job, 0 to 1, never backwards. */
      ratio: number
      completed: number | null
      total: number | null
    }
  | { type: 'compileLog'; jobId: string; level: CompileLogLevel; text: string }
  | {
      type: 'compileDone'
      jobId: string
      files: CompiledFile[]
      /** The pointer the engine loads, among `files`. */
      manifest: string
      triangles: number | null
      ms: number | null
    }
  | { type: 'compileFailed'; jobId: string; error: string; cancelled: boolean }
  | { type: 'ping' }
  | { type: 'pong' }

type Fields = Record<string, unknown>

const TOOL_NAME = /^[a-zA-Z0-9_-]{1,64}$/

function readJson(text: string): Fields | null {
  try {
    const value: unknown = JSON.parse(text)
    return isPlainRecord(value) ? value : null
  } catch {
    // Not JSON: the caller drops the message.
    return null
  }
}

function toolOf(value: unknown): WireTool | null {
  if (!isPlainRecord(value)) return null
  const { name, action, description, inputSchema, annotations } = value
  if (typeof name !== 'string' || !TOOL_NAME.test(name)) return null
  if (typeof action !== 'string' || !action) return null
  if (typeof description !== 'string' || !isPlainRecord(inputSchema)) return null
  const hints = isPlainRecord(annotations) ? annotations : {}
  return {
    name,
    action,
    description,
    inputSchema,
    annotations: {
      readOnlyHint: hints.readOnlyHint === true,
      destructiveHint: hints.destructiveHint === true,
      idempotentHint: hints.idempotentHint === true,
      openWorldHint: hints.openWorldHint === true,
    },
  }
}

/** The tools that read; one malformed descriptor drops itself, not the whole catalogue. */
function toolsOf(value: unknown): WireTool[] | null {
  if (!Array.isArray(value)) return null
  return value.map(toolOf).filter(tool => tool !== null)
}

function editorOf(value: unknown): EditorInfo | null {
  if (!isPlainRecord(value) || typeof value.version !== 'string') return null
  return {
    version: value.version,
    project: typeof value.project === 'string' ? value.project : null,
    visible: value.visible !== false,
  }
}

function resultOf(value: unknown): WireResult | null {
  if (!isPlainRecord(value)) return null
  if (value.ok === true) return { ok: true, data: value.data ?? null }
  if (value.ok === false && typeof value.error === 'string')
    return { ok: false, error: value.error }
  return null
}

/** What the bridge reads from the editor; null for anything malformed. */
export function parseEditorMessage(text: string): EditorMessage | null {
  const message = readJson(text)
  if (!message) return null
  switch (message.type) {
    case 'hello': {
      const tools = toolsOf(message.tools)
      const editor = editorOf(message.editor)
      if (!tools || !editor || typeof message.protocol !== 'number') return null
      return { type: 'hello', protocol: message.protocol, tools, editor }
    }
    case 'tools': {
      const tools = toolsOf(message.tools)
      return tools ? { type: 'tools', tools } : null
    }
    case 'editor': {
      const editor = editorOf(message.editor)
      return editor ? { type: 'editor', editor } : null
    }
    case 'result': {
      const result = resultOf(message.result)
      if (typeof message.id !== 'string' || !result) return null
      return { type: 'result', id: message.id, result }
    }
    case 'compile': {
      const { jobId, source, options } = message
      if (typeof jobId !== 'string' || typeof source !== 'string' || !isPlainRecord(options))
        return null
      return { type: 'compile', jobId, source, options }
    }
    case 'compileCancel':
      return typeof message.jobId === 'string'
        ? { type: 'compileCancel', jobId: message.jobId }
        : null
    case 'ping':
    case 'pong':
      return { type: message.type }
    default:
      return null
  }
}

const numberOrNull = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) ? value : null
const stringOrNull = (value: unknown) => (typeof value === 'string' ? value : null)

function compilerOf(value: unknown): CompilerInfo {
  const info = isPlainRecord(value) ? value : {}
  return {
    available: info.available === true,
    version: stringOrNull(info.version),
    reason: stringOrNull(info.reason),
  }
}

function filesOf(value: unknown): CompiledFile[] | null {
  if (!Array.isArray(value)) return null
  const files: CompiledFile[] = []
  for (const item of value) {
    if (!isPlainRecord(item) || typeof item.path !== 'string' || typeof item.size !== 'number')
      return null
    files.push({ path: item.path, size: item.size })
  }
  return files
}

const LOG_LEVELS: readonly string[] = ['info', 'warning', 'error']
const isLogLevel = (value: unknown): value is CompileLogLevel =>
  typeof value === 'string' && LOG_LEVELS.includes(value)

/** What the editor reads from the bridge; null for anything malformed. */
export function parseBridgeMessage(text: string): BridgeMessage | null {
  const message = readJson(text)
  if (!message) return null
  switch (message.type) {
    case 'welcome': {
      const bridge = isPlainRecord(message.bridge) ? message.bridge : {}
      return {
        type: 'welcome',
        bridge: { version: typeof bridge.version === 'string' ? bridge.version : '?' },
        session: typeof message.session === 'string' ? message.session : '',
        compiler: compilerOf(message.compiler),
      }
    }
    case 'call':
      if (typeof message.id !== 'string' || typeof message.action !== 'string') return null
      return { type: 'call', id: message.id, action: message.action, input: message.input ?? {} }
    case 'compileProgress':
      if (typeof message.jobId !== 'string') return null
      return {
        type: 'compileProgress',
        jobId: message.jobId,
        phase: typeof message.phase === 'string' ? message.phase : '',
        ratio: Math.min(1, Math.max(0, numberOrNull(message.ratio) ?? 0)),
        completed: numberOrNull(message.completed),
        total: numberOrNull(message.total),
      }
    case 'compileLog':
      if (typeof message.jobId !== 'string' || typeof message.text !== 'string') return null
      return {
        type: 'compileLog',
        jobId: message.jobId,
        level: isLogLevel(message.level) ? message.level : 'info',
        text: message.text,
      }
    case 'compileDone': {
      const files = filesOf(message.files)
      if (typeof message.jobId !== 'string' || typeof message.manifest !== 'string' || !files)
        return null
      return {
        type: 'compileDone',
        jobId: message.jobId,
        files,
        manifest: message.manifest,
        triangles: numberOrNull(message.triangles),
        ms: numberOrNull(message.ms),
      }
    }
    case 'compileFailed':
      if (typeof message.jobId !== 'string' || typeof message.error !== 'string') return null
      return {
        type: 'compileFailed',
        jobId: message.jobId,
        error: message.error,
        cancelled: message.cancelled === true,
      }
    case 'ping':
    case 'pong':
      return { type: message.type }
    default:
      return null
  }
}

/** A result as one JSON text, whatever an action returned: cycles and BigInts become a refusal. */
export function encodeResult(id: string, result: WireResult): string {
  try {
    return JSON.stringify({ type: 'result', id, result })
  } catch (error) {
    const refusal: WireResult = {
      ok: false,
      error: `The result could not be sent: ${messageOf(error)}`,
    }
    return JSON.stringify({ type: 'result', id, result: refusal })
  }
}
