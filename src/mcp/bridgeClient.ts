import { actionNameNow, runAction, toolDescriptors } from '@/core/actions/registry'
import { listeners } from '@/helpers/listeners'
import { readStored, writeStored } from '@/helpers/storage'
import { i18n } from '@/i18n/i18n'
import { useEditorStore, writeLog, type BridgeState } from '@/stores/editor'
import { useProjectStore } from '@/stores/project'
import { version } from '../../package.json'
import { messageOf } from '@shared/guards'
import { agentStarted } from './activity'
import {
  BRIDGE_PORT,
  CLOSE_REPLACED,
  CLOSE_STANDBY,
  EDITOR_PATH,
  PROTOCOL_VERSION,
  encodeResult,
  parseBridgeMessage,
  type BridgeMessage,
  type CompilerInfo,
  type EditorInfo,
  type EditorMessage,
} from './protocol'

/**
 * The editor's side of the MCP bridge (`bridge/server.ts`): a WebSocket to the bridge on this
 * machine, kept open with a backoff, that runs each call an agent makes as an action. Without a
 * bridge it says so once in the Output Log and keeps trying quietly, until « Connecter Claude » is
 * turned off.
 */

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]'])
const CHOICE_KEY = 't3d-editor.bridge'

/** A page served from this machine (`pnpm dev`): its developer's, which looks unless told not to. */
export const isLocalPage = () =>
  LOOPBACK.has(location.hostname) || location.hostname.endsWith('.localhost')

/**
 * « Connecter Claude » as the person set it, read from storage once a visit and held here: a
 * choice storage refused to keep lasts the visit all the same. `undefined` until first read.
 */
let choice: boolean | null | undefined
const choiceChanged = listeners()

/** « Connecter Claude » as the person set it, in this browser; null while they never did. */
export function bridgeChoice(): boolean | null {
  if (choice === undefined) {
    const stored = readStored(CHOICE_KEY)
    choice = stored === 'on' ? true : stored === 'off' ? false : null
  }
  return choice
}

export const onBridgeChoice = choiceChanged.on

/**
 * Where nobody chose: a local page looks, and so does one that names a port (`?bridgePort=`). The
 * published site does not: someone without Claude has nothing listening there, and the browser
 * may ask them about the knock.
 */
export function bridgeByDefault(): boolean {
  return isLocalPage() || new URLSearchParams(location.search).has('bridgePort')
}

/** Whether this page looks for a bridge on its visitor's machine: their choice, else the default. */
export function bridgeWanted(): boolean {
  return bridgeChoice() ?? bridgeByDefault()
}

/** Whether the page is looking for a bridge now, found or not: what « Connecter Claude » shows. */
export const isLooking = (bridge: BridgeState): boolean => bridge !== 'disabled'

/**
 * Turns « Connecter Claude » on or off for this site, in this browser, at once: on looks now, off
 * closes the socket and stops every retry, so the browser logs no more failed connections.
 */
export function setBridgeWanted(on: boolean): void {
  choice = on
  writeStored(CHOICE_KEY, on ? 'on' : 'off')
  choiceChanged.emit()
  if (on) startBridgeClient()
  else stopBridgeClient()
}

/** `?bridgePort=5298` pairs this page with a bridge started with `T3D_BRIDGE_PORT=5298`. */
function bridgePort(): number {
  const asked = Number(new URLSearchParams(location.search).get('bridgePort'))
  return Number.isInteger(asked) && asked > 0 && asked < 65536 ? asked : BRIDGE_PORT
}

const BRIDGE_URL = `ws://127.0.0.1:${bridgePort()}${EDITOR_PATH}`
/** This page's bridge over HTTP: its `/compile` routes, and the MCP address shown to a person. */
export const BRIDGE_HTTP = `http://127.0.0.1:${bridgePort()}`
const RETRY_MS = [1000, 2000, 4000, 8000, 15_000]

let started = false
let socket: WebSocket | null = null
let attempt = 0
let retry: ReturnType<typeof setTimeout> | undefined
let wasConnected = false
let toldMissing = false
/** Another tab took the bridge: this one waits until the person uses it again. */
let replaced = false

/** The connected bridge as the features that use it beyond actions see it (model compiling). */
export type BridgeLink = {
  /** `http://127.0.0.1:5198`, for the `/compile` uploads and downloads. */
  http: string
  /** This page's token for those requests. */
  session: string
  /** The bridge's own version, as its welcome gave it: the status line's AI panel shows it. */
  version: string
  compiler: CompilerInfo
  send(message: EditorMessage): void
}

/** Bridge messages the action catalogue does not handle: the compile events. */
export type BridgeEvent = Exclude<BridgeMessage, { type: 'welcome' | 'call' | 'ping' | 'pong' }>

let link: BridgeLink | null = null
const linkChanged = listeners<BridgeLink | null>()
const bridgeEvents = listeners<BridgeEvent>()

export const bridgeLink = (): BridgeLink | null => link

/** Called with the new link when the bridge connects, and with null when it goes away. */
export const onBridgeLink = linkChanged.on

export const onBridgeEvent = bridgeEvents.on

function setLink(next: BridgeLink | null) {
  link = next
  linkChanged.emit(next)
}

const setBridge = (bridge: BridgeState) => {
  if (useEditorStore.getState().bridge !== bridge) useEditorStore.setState({ bridge })
}

const editorInfo = (): EditorInfo => ({
  version,
  project: useProjectStore.getState().project?.name ?? null,
  visible: document.visibilityState === 'visible',
})

function send(target: WebSocket, message: EditorMessage | string) {
  if (target.readyState === WebSocket.OPEN)
    target.send(typeof message === 'string' ? message : JSON.stringify(message))
}

async function answer(target: WebSocket, id: string, action: string, input: unknown) {
  // A name the bridge's catalogue no longer lists comes as it was sent: shown as the one it runs.
  const name = actionNameNow(action)
  const done = agentStarted(name)
  try {
    send(target, encodeResult(id, await runAction(name, input, 'mcp')))
  } catch (error) {
    // What runs around an action (its availability, the listeners) can throw too: the agent gets
    // the reason now rather than the bridge's timeout a minute later.
    send(target, encodeResult(id, { ok: false, error: messageOf(error) }))
  } finally {
    done()
  }
}

function schedule() {
  clearTimeout(retry)
  const delay = RETRY_MS[Math.min(attempt, RETRY_MS.length - 1)]
  attempt++
  retry = setTimeout(connect, delay)
}

function connect() {
  if (socket || replaced) return
  clearTimeout(retry)
  if (attempt === 0) setBridge('connecting')
  const current = new WebSocket(BRIDGE_URL)
  socket = current

  current.onopen = () => {
    const hello: EditorMessage = {
      type: 'hello',
      protocol: PROTOCOL_VERSION,
      tools: toolDescriptors(),
      editor: editorInfo(),
    }
    send(current, hello)
  }

  current.onmessage = event => {
    const message = typeof event.data === 'string' ? parseBridgeMessage(event.data) : null
    if (!message) return
    switch (message.type) {
      case 'welcome':
        attempt = 0
        wasConnected = true
        setBridge('connected')
        writeLog('info', 'mcp', i18n.t('mcp.connected', { version: message.bridge.version }))
        setLink({
          http: BRIDGE_HTTP,
          session: message.session,
          version: message.bridge.version,
          compiler: message.compiler,
          send: next => send(current, next),
        })
        return
      case 'call':
        void answer(current, message.id, message.action, message.input)
        return
      case 'ping':
        send(current, { type: 'pong' })
        return
      case 'pong':
        return
      default:
        bridgeEvents.emit(message)
    }
  }

  current.onclose = event => {
    if (socket !== current) return
    socket = null
    if (link) setLink(null)
    if (useEditorStore.getState().bridge === 'connected')
      writeLog('info', 'mcp', i18n.t('mcp.disconnected'))
    setBridge('off')
    if (event.code === CLOSE_REPLACED || event.code === CLOSE_STANDBY) {
      // Another tab has the bridge: this one asks again when the person comes back to it.
      replaced = true
      if (event.code === CLOSE_REPLACED) writeLog('info', 'mcp', i18n.t('mcp.replaced'))
      return
    }
    if (!wasConnected && !toldMissing) {
      toldMissing = true
      writeLog('info', 'mcp', i18n.t('mcp.unavailable'))
    }
    schedule()
  }
}

/** Back on this tab: try at once, and take the bridge back from another tab. */
function resume() {
  if (socket) return
  replaced = false
  attempt = 0
  connect()
}

/** What `stopBridgeClient` undoes: the listeners `startBridgeClient` put up. */
let teardown: (() => void) | null = null

export function startBridgeClient(): void {
  if (started) return
  if (!bridgeWanted()) return setBridge('disabled')
  started = true
  // A start after a stop: the stop's wanted close must not hold this one back.
  replaced = false
  attempt = 0
  connect()
  const shown = () => {
    if (document.visibilityState === 'visible') resume()
    if (socket) send(socket, { type: 'editor', editor: editorInfo() })
  }
  window.addEventListener('focus', resume)
  document.addEventListener('visibilitychange', shown)
  const unsubscribe = useProjectStore.subscribe((state, previous) => {
    if (state.project?.name === previous.project?.name || !socket) return
    send(socket, { type: 'editor', editor: editorInfo() })
  })
  teardown = () => {
    window.removeEventListener('focus', resume)
    document.removeEventListener('visibilitychange', shown)
    unsubscribe()
  }
}

/** Lets the bridge go and stops looking for it: « Connecter Claude » turned off. */
export function stopBridgeClient(): void {
  teardown?.()
  teardown = null
  started = false
  clearTimeout(retry)
  // Marks the close as wanted, so the socket's own handler schedules no retry.
  replaced = true
  const closing = socket
  socket = null
  closing?.close()
  setLink(null)
  setBridge('disabled')
}

// A hot update re-runs this module: the old socket must not linger as a second editor.
import.meta.hot?.dispose(stopBridgeClient)
