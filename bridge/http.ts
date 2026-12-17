import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { resolve } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { WebSocketServer } from 'ws'
import {
  admitsCompile,
  admitsEditor,
  admitsHttp,
  corsHeaders,
  editorOrigins,
  siteOrigin,
} from './access.ts'
import { createCompiler, type Compiler } from './compile.ts'
import { createHub, type Hub } from './hub.ts'
import { localBackend, protocolServer, type Backend } from './mcp.ts'
import {
  BRIDGE_PORT,
  CALL_TIMEOUT_MS,
  COMPILE_PATH,
  EDITOR_PATH,
  EDITOR_PORT,
  editorUrlAt,
  MCP_PATH,
  portNumber,
  positiveNumber,
  STATUS_PATH,
} from '../src/mcp/protocol.ts'
import { messageOf } from '../src/shared/guards.ts'

/** The bridge process: one HTTP server on the loopback for MCP, the status and the editor. */

export type BridgeConfig = {
  port: number
  /** Required as `Authorization: Bearer …` on `/mcp` and `/status` when set. */
  token: string | null
  editorOrigins: string[]
  /** Where an agent is told to open the editor: the first site named, else the dev server. */
  editorUrl: string
  /** Whether `editorUrl` is the dev server (`pnpm dev`) rather than a site named with `--origin`. */
  editorIsDevServer: boolean
  /** How long a call waits for the editor: `CALL_TIMEOUT_MS` at least, which the editor's own
   *  waits are measured against (`CALL_WAIT_SECONDS`). */
  timeoutMs: number
  /** What `T3D_CALL_TIMEOUT_MS` asked when it was under that least, raised to it: said at start. */
  raisedTimeoutMs: number | null
  /** The native model compiler, or null when none was found. */
  compiler: string | null
  /** Where the last editor catalogue is kept; null keeps none. */
  cachePath: string | null
}

/** Every value given to `--origin` on the command line, as `--origin x` or `--origin=x`. */
export function originFlags(argv: readonly string[]): string[] {
  return argv.flatMap((arg, index) => {
    if (arg.startsWith('--origin=')) return [arg.slice('--origin='.length)]
    const next = argv[index + 1]
    return arg === '--origin' && next !== undefined ? [next] : []
  })
}

export function readConfig(
  env: NodeJS.ProcessEnv,
  compiler: string | null,
  argv: readonly string[] = [],
): BridgeConfig {
  const named = originFlags(argv)
  const site = named.find(url => siteOrigin(url) !== null)
  const askedTimeout = positiveNumber(env.T3D_CALL_TIMEOUT_MS, CALL_TIMEOUT_MS)
  const editorPort = portNumber(env.T3D_PORT, EDITOR_PORT)
  return {
    port: portNumber(env.T3D_BRIDGE_PORT, BRIDGE_PORT),
    token: env.T3D_BRIDGE_TOKEN?.trim() || null,
    editorOrigins: editorOrigins(env.T3D_EDITOR_ORIGINS, named, editorPort),
    editorUrl: site ? new URL(site).href : editorUrlAt(editorPort),
    editorIsDevServer: !site,
    // Raised only: under it, a wait the editor holds open (task.wait, compile.wait) is cut off.
    timeoutMs: Math.max(CALL_TIMEOUT_MS, askedTimeout),
    raisedTimeoutMs: askedTimeout < CALL_TIMEOUT_MS ? askedTimeout : null,
    compiler,
    cachePath: resolve(import.meta.dirname, '.cache/tools.json'),
  }
}

export const mcpUrl = (config: BridgeConfig) => `http://127.0.0.1:${config.port}${MCP_PATH}`
export const statusUrl = (config: BridgeConfig) => `http://127.0.0.1:${config.port}${STATUS_PATH}`

/** `GET /status`, also how a second process recognises a bridge on the port. */
export const BRIDGE_ID = 'trillion3d-bridge'

export type RunningBridge = {
  /** The port it listens on: the configured one, or the one the system gave for 0. */
  port: number
  hub: Hub
  compiler: Compiler
  backend: Backend
  status(): Record<string, unknown>
  close(): Promise<void>
}

async function serveMcp(
  request: IncomingMessage,
  response: ServerResponse,
  backend: Backend,
  version: string,
  editorUrl: string,
) {
  const server = protocolServer(() => backend, { version, listChanged: false, editorUrl })
  // Stateless and plain JSON: every call is one round trip that ran an action or did not.
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
    // Agents send assets as base64 (files.write, files.import): the SDK's 4 MB is one texture.
    maxRequestBodySize: MAX_MESSAGE_BYTES,
  })
  response.on('close', () => {
    void transport.close()
    void server.close()
  })
  await server.connect(transport)
  await transport.handleRequest(request, response)
}

function listen(http: ReturnType<typeof createServer>, port: number): Promise<void> {
  return new Promise((resolvePromise, reject) => {
    const failed = (error: Error) => reject(error)
    http.once('error', failed)
    // 127.0.0.1, never all interfaces: the bridge runs actions in the person's editor.
    http.listen(port, '127.0.0.1', () => {
      http.off('error', failed)
      resolvePromise()
    })
  })
}

/** The largest call or result one message carries, both on MCP and on the editor's socket. */
const MAX_MESSAGE_BYTES = 64 * 1024 * 1024

export const isPortTaken = (error: unknown) =>
  error instanceof Error && 'code' in error && error.code === 'EADDRINUSE'

/** Starts the bridge; rejects with `EADDRINUSE` when another process holds the port. */
export async function startBridge(
  config: BridgeConfig,
  version: string,
  log: (line: string) => void,
): Promise<RunningBridge> {
  const compiler = createCompiler({
    executable: config.compiler,
    log,
    emit: message => hub.emit(message),
  })
  const hub = createHub({
    version,
    timeoutMs: config.timeoutMs,
    cachePath: config.cachePath,
    editorUrl: config.editorUrl,
    editorIsDevServer: config.editorIsDevServer,
    log,
    compiler,
  })
  await Promise.all([hub.loadCache(), compiler.probe()])

  let port = config.port
  const status = () => ({
    bridge: BRIDGE_ID,
    version,
    mcp: mcpUrl(config),
    editorUrl: config.editorUrl,
    tokenRequired: config.token !== null,
    editor: hub.status(),
    compiler: compiler.info(),
    catalogue: hub.catalogue(),
  })
  const backend = localBackend({
    hub,
    status,
    log,
    graceMs: 5000,
    editorUrl: config.editorUrl,
    editorIsDevServer: config.editorIsDevServer,
  })

  const route = async (request: IncomingMessage, response: ServerResponse) => {
    const path = (request.url ?? '').split('?')[0]
    if (path.startsWith(`${COMPILE_PATH}/`)) return serveCompile(request, response, path)
    const verdict = admitsHttp(request.headers, port, config.token)
    if (verdict !== 'granted') {
      log(`refused an HTTP request: ${verdict}`)
      return response.writeHead(403).end()
    }
    if (path === MCP_PATH) return serveMcp(request, response, backend, version, config.editorUrl)
    if (path === STATUS_PATH && request.method === 'GET') {
      response.writeHead(200, { 'content-type': 'application/json' })
      return response.end(JSON.stringify(status()))
    }
    response.writeHead(404).end()
  }

  /** `/compile/<job>/source/<path>` (PUT), `/compile/<job>/output/<path>` (GET), `/compile/<job>` (DELETE). */
  async function serveCompile(request: IncomingMessage, response: ServerResponse, path: string) {
    const cors = corsHeaders(request.headers, config.editorOrigins)
    const answer = (status: number, body?: string) => response.writeHead(status, cors).end(body)
    if (request.method === 'OPTIONS') return answer(Object.keys(cors).length ? 204 : 403)
    const verdict = admitsCompile(request.headers, port, config.editorOrigins, hub.sessionToken())
    if (verdict !== 'granted') {
      log(`refused a compile request: ${verdict}`)
      return answer(403)
    }
    let parts: string[]
    try {
      parts = path
        .slice(COMPILE_PATH.length + 1)
        .split('/')
        .map(decodeURIComponent)
    } catch {
      return answer(400, 'bad path')
    }
    const [jobId, area, ...rest] = parts
    const file = rest.join('/')
    try {
      if (request.method === 'DELETE' && area === undefined) {
        await compiler.remove(jobId)
        return answer(204)
      }
      if (request.method === 'PUT' && area === 'source' && file) {
        await compiler.receive(jobId, file, request)
        return answer(204)
      }
      if (request.method === 'GET' && area === 'output' && file) {
        const found = compiler.output(jobId, file)
        if (!found) return answer(404)
        response.writeHead(200, { ...cors, 'content-type': 'application/octet-stream' })
        await pipeline(found.stream(), response)
        return
      }
      return answer(404)
    } catch (error) {
      log(`compile request failed: ${String(error)}`)
      if (!response.headersSent) answer(400, messageOf(error))
    }
  }

  const http = createServer((request, response) => {
    void (async () => {
      try {
        await route(request, response)
      } catch (error) {
        log(`a request failed: ${String(error)}`)
        if (!response.headersSent) response.writeHead(500).end()
      }
    })()
  })

  // Screenshots and agents' files travel as base64 inside one message.
  const sockets = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE_BYTES })
  http.on('upgrade', (request, socket, head) => {
    const path = (request.url ?? '').split('?')[0]
    const verdict =
      path === EDITOR_PATH ? admitsEditor(request.headers, port, config.editorOrigins) : 'badPath'
    if (verdict !== 'granted') {
      log(`refused an editor connection: ${verdict} (origin ${request.headers.origin ?? 'none'})`)
      socket.end('HTTP/1.1 403 Forbidden\r\n\r\n')
      return
    }
    sockets.handleUpgrade(request, socket, head, ws => hub.attach(ws))
  })

  await listen(http, config.port)
  const address = http.address()
  port = address !== null && typeof address === 'object' ? address.port : config.port

  return {
    port,
    hub,
    compiler,
    backend,
    status,
    async close() {
      hub.close()
      sockets.close()
      http.closeAllConnections()
      await new Promise<void>(resolvePromise => http.close(() => resolvePromise()))
      await compiler.close()
    },
  }
}
