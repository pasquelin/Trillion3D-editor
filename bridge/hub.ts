import { createHash, randomBytes } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import type { WebSocket } from 'ws'
import {
  CLOSE_PROTOCOL,
  CLOSE_REPLACED,
  CLOSE_STANDBY,
  EDITOR_URL,
  PROTOCOL_VERSION,
  parseEditorMessage,
  type BridgeMessage,
  type EditorMessage,
  type CompilerInfo,
  type EditorInfo,
  type WireResult,
  type WireTool,
} from '../src/mcp/protocol.ts'
import { listeners } from '../src/helpers/listeners.ts'
import { messageOf } from '../src/shared/guards.ts'
import { catalogueKey } from './results.ts'

/**
 * The one editor page the bridge drives: its socket, its catalogue, the calls waiting for it.
 * The catalogue is kept on disk too, so an agent started before the page still sees every tool
 * (and is told to open the editor when it calls one).
 */

export type HubOptions = {
  version: string
  /** Milliseconds a call may wait for the editor's answer. */
  timeoutMs: number
  /** Where the last catalogue is kept between runs; null keeps none (tests). */
  cachePath: string | null
  /** Where an agent is told to open the editor; the dev server by default. */
  editorUrl?: string
  /** Whether `editorUrl` is the dev server; true by default, with it. */
  editorIsDevServer?: boolean
  log(line: string): void
  /** The model compiler's side of the wire (`compile.ts`); absent in tests. */
  compiler?: {
    info(): CompilerInfo
    start(jobId: string, source: string, options: Record<string, unknown>): Promise<void>
    cancel(jobId: string): void
    dropAll(): Promise<void>
  }
}

export type EditorStatus = {
  connected: boolean
  editor: EditorInfo | null
  connectedAt: number | null
  tools: number
}

type Pending = {
  action: string
  resolve(result: WireResult): void
  timer: ReturnType<typeof setTimeout>
}

type Session = {
  socket: WebSocket
  editor: EditorInfo
  tools: WireTool[]
  connectedAt: number
  /** Authorises this page's `/compile` requests; new for every page. */
  token: string
}

const HELLO_WITHIN_MS = 5000
const PING_EVERY_MS = 20_000

/** What a call answers with no page connected, pointing at where the editor is. */
export const noEditor = (editorUrl: string = EDITOR_URL, devServer = true) =>
  `No Trillion3D Editor page is connected to the bridge. Open ${editorUrl} in Chrome or Edge ` +
  (devServer
    ? '(if it does not load, run `pnpm dev` in the Trillion3D-Editor folder first), '
    : '(on that site, turn on Help › Connect an AI › Connect Claude once), ') +
  'wait until its status bar shows the AI as connected, then call the tool again. ' +
  '`bridge_status` tells whether an editor is connected; `bridge_editor_url` with ' +
  '{"open": true} opens it in the browser.'

export type Hub = ReturnType<typeof createHub>

const fingerprintOf = (tools: readonly WireTool[]) =>
  createHash('sha256').update(catalogueKey(tools)).digest('hex').slice(0, 16)

export function createHub(options: HubOptions) {
  let session: Session | null = null
  let cached: WireTool[] = []
  /** `cached`'s fingerprint, made as it changes: a stdio bridge polls `/status` every 3 s. */
  let fingerprint = fingerprintOf(cached)
  let nextId = 1
  const pending = new Map<string, Pending>()
  const toolsChanged = listeners()
  const sessionChanged = listeners()

  const tools = () => session?.tools ?? cached

  /** Holds a catalogue, and tells the `tools/list` listeners when it is not the one held. */
  const takeTools = (list: WireTool[]) => {
    const before = fingerprint
    cached = list
    fingerprint = fingerprintOf(list)
    if (fingerprint === before) return
    toolsChanged.emit()
  }

  const send = (socket: WebSocket, message: BridgeMessage) => socket.send(JSON.stringify(message))

  /** A compile started without waiting: a write of its job that fails (its folder removed
   *  meanwhile, a full disk) reaches the page as a failed job, and never ends the bridge. */
  async function startCompile(
    socket: WebSocket,
    { jobId, source, options: compileOptions }: Extract<EditorMessage, { type: 'compile' }>,
  ) {
    try {
      await options.compiler?.start(jobId, source, compileOptions)
    } catch (error) {
      send(socket, { type: 'compileFailed', jobId, error: messageOf(error), cancelled: false })
    }
  }

  const settleAll = (error: string) => {
    for (const [id, call] of pending) {
      clearTimeout(call.timer)
      pending.delete(id)
      call.resolve({ ok: false, error })
    }
  }

  async function loadCache() {
    if (!options.cachePath) return
    try {
      const parsed = parseEditorMessage(await readFile(options.cachePath, 'utf8'))
      if (parsed?.type === 'tools') takeTools(parsed.tools)
    } catch (error) {
      // No cache yet is the ordinary first run.
      if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT'))
        options.log(`could not read the tool cache: ${String(error)}`)
    }
  }

  async function saveCache(list: WireTool[]) {
    if (!options.cachePath) return
    try {
      await mkdir(dirname(options.cachePath), { recursive: true })
      await writeFile(options.cachePath, JSON.stringify({ type: 'tools', tools: list }))
    } catch (error) {
      options.log(`could not write the tool cache: ${String(error)}`)
    }
  }

  function adopt(socket: WebSocket, editor: EditorInfo, list: WireTool[]) {
    const previous = session
    const token = randomBytes(24).toString('hex')
    session = { socket, editor, tools: list, connectedAt: Date.now(), token }
    if (previous) {
      // The newest page wins: an agent drives the tab its person last opened.
      options.log('a newer editor page connected; the previous one is let go')
      settleAll('The editor page was replaced by another tab before it answered. Call again.')
      void options.compiler?.dropAll()
      previous.socket.close(CLOSE_REPLACED, 'replaced by a newer editor page')
    }
    options.log(
      `editor connected (v${editor.version}, project ${editor.project ?? 'none'}, ${list.length} tools)`,
    )
    const compiler = options.compiler?.info() ?? {
      available: false,
      version: null,
      reason: 'No compiler here',
    }
    send(socket, {
      type: 'welcome',
      bridge: { version: options.version },
      session: token,
      compiler,
    })
    void saveCache(list)
    takeTools(list)
    sessionChanged.emit()
  }

  /** A socket that passed the Origin check. It becomes the editor once it says hello. */
  function attach(socket: WebSocket) {
    let alive = true
    let greeted = false
    const helloTimer = setTimeout(() => {
      if (!greeted) socket.close(CLOSE_PROTOCOL, 'no hello')
    }, HELLO_WITHIN_MS)
    const pinger = setInterval(() => {
      if (!alive) return socket.terminate()
      alive = false
      socket.ping()
    }, PING_EVERY_MS)
    socket.on('pong', () => {
      alive = true
    })

    socket.on('message', (raw, binary) => {
      alive = true
      const message = binary ? null : parseEditorMessage(raw.toString())
      if (!message) return options.log('dropped a malformed message from the editor')
      if (message.type === 'hello') {
        if (message.protocol !== PROTOCOL_VERSION) {
          options.log(`editor speaks protocol ${message.protocol}, the bridge ${PROTOCOL_VERSION}`)
          return socket.close(CLOSE_PROTOCOL, 'protocol version mismatch: restart both')
        }
        greeted = true
        clearTimeout(helloTimer)
        // Tabs reloading together race; a hidden one must not take the bridge from a page in use.
        if (
          session &&
          session.socket !== socket &&
          !message.editor.visible &&
          session.editor.visible
        ) {
          options.log('a hidden editor page waits: another page is connected')
          return socket.close(CLOSE_STANDBY, 'another editor page is connected')
        }
        return adopt(socket, message.editor, message.tools)
      }
      if (session?.socket !== socket) return
      switch (message.type) {
        case 'tools': {
          session.tools = message.tools
          void saveCache(message.tools)
          return takeTools(message.tools)
        }
        case 'editor': {
          const before = session.editor.project
          session.editor = message.editor
          if (before !== message.editor.project)
            options.log(`editor project: ${message.editor.project ?? 'none'}`)
          return
        }
        case 'result': {
          const call = pending.get(message.id)
          if (!call) return options.log(`a late answer to ${message.id} was dropped`)
          clearTimeout(call.timer)
          pending.delete(message.id)
          return call.resolve(message.result)
        }
        case 'compile':
          if (options.compiler) return void startCompile(socket, message)
          return send(socket, {
            type: 'compileFailed',
            jobId: message.jobId,
            error: 'This bridge cannot compile',
            cancelled: false,
          })
        case 'compileCancel':
          return options.compiler?.cancel(message.jobId)
        case 'ping':
          return send(socket, { type: 'pong' })
        case 'pong':
          return
      }
    })

    socket.on('close', () => {
      clearTimeout(helloTimer)
      clearInterval(pinger)
      if (session?.socket !== socket) return
      session = null
      options.log('editor disconnected')
      settleAll(
        'The editor page closed or reloaded before it answered. Call again once it is back.',
      )
      void options.compiler?.dropAll()
      sessionChanged.emit()
    })
    socket.on('error', error => options.log(`editor socket error: ${error.message}`))
  }

  /** Runs one action in the editor. Never throws: no editor, a timeout, a refusal are results. */
  function call(action: string, input: unknown): Promise<WireResult> {
    const current = session
    if (!current)
      return Promise.resolve({
        ok: false,
        error: noEditor(options.editorUrl, options.editorIsDevServer),
      })
    const id = `c${nextId++}`
    return new Promise(resolve => {
      const timer = setTimeout(() => {
        pending.delete(id)
        resolve({
          ok: false,
          error:
            `${action} got no answer from the editor within ${Math.round(options.timeoutMs / 1000)} s. ` +
            'The editor tab may be in the background (browsers pause rendering there) or busy: ' +
            'bring it to the front, check bridge_status, then call again.',
        })
      }, options.timeoutMs)
      pending.set(id, { action, resolve, timer })
      try {
        send(current.socket, { type: 'call', id, action, input })
      } catch (error) {
        clearTimeout(timer)
        pending.delete(id)
        resolve({ ok: false, error: `Could not reach the editor: ${String(error)}` })
      }
    })
  }

  function status(): EditorStatus {
    return {
      connected: session !== null,
      editor: session?.editor ?? null,
      connectedAt: session?.connectedAt ?? null,
      tools: session?.tools.length ?? 0,
    }
  }

  return {
    loadCache,
    attach,
    call,
    status,
    /** The live catalogue, or the last one seen when no editor is connected. */
    tools,
    /** A short hash of `tools()`, which a stdio bridge compares to tell its client of a change. */
    catalogue: () => fingerprint,
    /** Sends to the connected page; false when there is none. */
    emit(message: BridgeMessage): boolean {
      if (!session) return false
      send(session.socket, message)
      return true
    },
    /** The connected page's `/compile` token, or null. */
    sessionToken: () => session?.token ?? null,
    /** The tool name's action, from the live catalogue: nothing runs without an editor. A name it
     *  no longer lists goes to the editor as it came, which runs an earlier one under the name it
     *  took (`currentActionName`) and refuses any other. */
    actionOf: (name: string) =>
      session ? (session.tools.find(tool => tool.name === name)?.action ?? name) : null,
    onToolsChanged: toolsChanged.on,
    /** An editor connected or went away. */
    onSession: sessionChanged.on,
    close() {
      settleAll('The bridge is shutting down.')
      session?.socket.close(1001, 'bridge shutting down')
      session = null
    },
  }
}
