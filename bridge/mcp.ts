import { spawn } from 'node:child_process'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  type CallToolResult,
  type Tool,
} from '@modelcontextprotocol/sdk/types.js'
import { noEditor, type Hub } from './hub.ts'
import { failure, mcpTool, toolResult } from './results.ts'

/** What an MCP server answers from: the editor behind this process, or a bridge it proxies. */
export type Backend = {
  listTools(): Promise<Tool[]>
  callTool(name: string, args: Record<string, unknown>): Promise<CallToolResult>
}

export const instructions = (editorUrl: string) =>
  'Trillion3D Editor: a game editor (levels, actors, scripts, play mode, web export) on a WebGPU ' +
  'engine. Every tool is one editor action, run in the open editor page. Start with editor_state ' +
  'and editor_listActions; check what you build with viewport_screenshot. A tool whose description ' +
  'ends with [risk: destructive] removes or overwrites project files (they go to .trash/). If a ' +
  `tool says no editor is connected, the person must open ${editorUrl}. ` +
  'To learn the engine itself, editor_help gives the Trillion3D site: its course, the API ' +
  'reference of every class and option, runnable examples and a sandbox.'

const EMPTY_INPUT: Tool['inputSchema'] = {
  type: 'object',
  properties: {},
  additionalProperties: false,
}

const BRIDGE_TOOLS: Tool[] = [
  {
    name: 'bridge_status',
    description:
      'Whether a Trillion3D Editor page is connected to this MCP bridge, its version, the project ' +
      'it has open and how many tools it offers. Call it when a tool reports no editor.',
    inputSchema: EMPTY_INPUT,
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'bridge_editor_url',
    description:
      'The address of the Trillion3D Editor page this bridge drives. With {"open": true} it also ' +
      'opens it in the default browser of this machine (Chrome or Edge are needed for WebGPU).',
    inputSchema: {
      type: 'object',
      properties: { open: { type: 'boolean', description: 'Open the page in the browser too' } },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
]

function openInBrowser(url: string): Promise<boolean> {
  const [command, args] =
    process.platform === 'darwin'
      ? ['open', [url]]
      : process.platform === 'win32'
        ? ['cmd', ['/c', 'start', '', url]]
        : ['xdg-open', [url]]
  return new Promise(resolve => {
    const child = spawn(command, args, { stdio: 'ignore', detached: true })
    child.once('error', () => resolve(false))
    child.once('spawn', () => {
      child.unref()
      resolve(true)
    })
  })
}

export type LocalOptions = {
  hub: Hub
  status(): Record<string, unknown>
  log(line: string): void
  /** How long a call waits for an editor page that is (re)loading before it gives up. */
  graceMs: number
  /** Where the editor is: the site it is published on, or the dev server. */
  editorUrl: string
  /** Whether `editorUrl` is the dev server rather than a published site. */
  editorIsDevServer: boolean
}

/** The bridge's own tools plus the editor's, run through the hub. */
export function localBackend(options: LocalOptions): Backend {
  const { hub, status, log, graceMs, editorUrl, editorIsDevServer } = options
  const waitForEditor = async () => {
    if (hub.status().connected) return
    // A page reloading (HMR, a refresh) is back within a second or two: worth one short wait.
    await new Promise<void>(resolve => {
      const timer = setTimeout(() => {
        stop()
        resolve()
      }, graceMs)
      const stop = hub.onSession(() => {
        if (!hub.status().connected) return
        clearTimeout(timer)
        stop()
        resolve()
      })
    })
  }

  return {
    listTools: async () => [...BRIDGE_TOOLS, ...hub.tools().map(mcpTool)],
    async callTool(name, args) {
      if (name === 'bridge_status')
        return { content: [{ type: 'text', text: JSON.stringify(status()) }] }
      if (name === 'bridge_editor_url') {
        const opened = args.open === true ? await openInBrowser(editorUrl) : false
        return { content: [{ type: 'text', text: JSON.stringify({ url: editorUrl, opened }) }] }
      }
      await waitForEditor()
      // Null only while no editor is connected.
      const action = hub.actionOf(name)
      if (!action) return failure(noEditor(editorUrl, editorIsDevServer))
      const started = Date.now()
      const result = await hub.call(action, args)
      log(`${action} ${result.ok ? 'ok' : `refused: ${result.error}`} (${Date.now() - started} ms)`)
      return toolResult(result)
    },
  }
}

/**
 * A bridge already running in another process (`pnpm bridge`, or the first `pnpm mcp`),
 * reached as an MCP client. The connection is made again after any failure.
 */
export function remoteBackend(
  url: string,
  token: string | null,
  version: string,
  log: (line: string) => void,
) {
  let client: Client | null = null

  const connected = async () => {
    if (client) return client
    const fresh = new Client({ name: 'trillion3d-bridge-proxy', version })
    const headers: Record<string, string> = token ? { authorization: `Bearer ${token}` } : {}
    await fresh.connect(
      new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers } }),
    )
    client = fresh
    return fresh
  }

  const reset = async () => {
    const stale = client
    client = null
    try {
      await stale?.close()
    } catch (error) {
      log(`the proxy connection did not close cleanly: ${String(error)}`)
    }
  }

  const backend: Backend = {
    async listTools() {
      try {
        return (await (await connected()).listTools()).tools
      } catch (error) {
        await reset()
        throw error
      }
    },
    async callTool(name, args) {
      try {
        const result = await (
          await connected()
        ).callTool({ name, arguments: args }, undefined, {
          timeout: 10 * 60_000,
        })
        // The SDK's result type also admits the protocol's legacy `toolResult` shape, which a
        // bridge of this repository never answers.
        return result as CallToolResult
      } catch (error) {
        await reset()
        throw error
      }
    },
  }
  return { backend, reset }
}

/** The MCP server for one HTTP request, or the one stdio session. */
export function protocolServer(
  backend: () => Backend,
  options: { version: string; listChanged: boolean; editorUrl: string },
): Server {
  const server = new Server(
    { name: 'trillion3d-editor', title: 'Trillion3D Editor', version: options.version },
    {
      capabilities: { tools: { listChanged: options.listChanged } },
      instructions: instructions(options.editorUrl),
    },
  )
  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: await backend().listTools(),
  }))
  server.setRequestHandler(CallToolRequestSchema, async request => {
    try {
      return await backend().callTool(request.params.name, request.params.arguments ?? {})
    } catch (error) {
      return failure(`The bridge could not run ${request.params.name}: ${String(error)}`)
    }
  })
  return server
}
