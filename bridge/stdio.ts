import type { Tool } from '@modelcontextprotocol/sdk/types.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import {
  BRIDGE_ID,
  isPortTaken,
  mcpUrl,
  statusUrl,
  type BridgeConfig,
  type RunningBridge,
} from './http.ts'
import { remoteBackend, protocolServer, type Backend } from './mcp.ts'

/**
 * `pnpm mcp`: the bridge as a command an agent spawns, MCP over stdin/stdout. It owns the port
 * when it is free; when another bridge holds it, it proxies to that one and takes the port over
 * if that bridge goes away. stdout is the protocol: every log line goes to stderr.
 */

export type StdioOptions = {
  config: BridgeConfig
  version: string
  log(line: string): void
  /** The bridge this process started, or null when the port was taken. */
  owned: RunningBridge | null
  start(): Promise<RunningBridge>
}

const POLL_MS = 3000

export async function runStdio(options: StdioOptions): Promise<void> {
  const { config, version, log } = options
  let owned = options.owned
  const remote = remoteBackend(mcpUrl(config), config.token, version, log)

  const server = protocolServer(() => current(), {
    version,
    listChanged: true,
    editorUrl: config.editorUrl,
  })
  const notify = async () => {
    try {
      await server.sendToolListChanged()
    } catch (error) {
      log(`could not tell the client the tools changed: ${String(error)}`)
    }
  }

  const adopt = (bridge: RunningBridge) => {
    owned = bridge
    bridge.hub.onToolsChanged(() => void notify())
  }

  let taking: Promise<boolean> | null = null
  const takeOver = () => {
    taking ??= (async () => {
      try {
        adopt(await options.start())
        log(`the other bridge is gone: this process now serves ${mcpUrl(config)}`)
        void notify()
        return true
      } catch (error) {
        if (!isPortTaken(error)) log(`could not take the port over: ${String(error)}`)
        return false
      } finally {
        taking = null
      }
    })()
    return taking
  }

  /** The tools a repeat cannot harm, from the last list: the only calls run again after a takeover. */
  const repeatable = new Set<string>()
  const remember = (tools: Tool[]) => {
    for (const tool of tools) if (tool.annotations?.readOnlyHint) repeatable.add(tool.name)
    return tools
  }

  /** Calls go to the other bridge; when it stops answering, this process tries to be the bridge. */
  const proxy: Backend = {
    async listTools() {
      try {
        return remember(await remote.backend.listTools())
      } catch (error) {
        if (await takeOver()) return remember(await current().listTools())
        throw error
      }
    },
    async callTool(name, args) {
      try {
        return await remote.backend.callTool(name, args)
      } catch (error) {
        if (!(await takeOver())) throw error
        // The editor may have run it before the other bridge died: only a read is asked again.
        if (repeatable.has(name)) return current().callTool(name, args)
        throw new Error(
          `The bridge stopped during ${name}; the editor may or may not have run it. ` +
            'Check with editor_state (or the matching read tool) before calling it again.',
        )
      }
    },
  }
  const current = (): Backend => owned?.backend ?? proxy

  if (owned) adopt(owned)
  else await watchRemote(config, log, notify, takeOver, () => owned !== null)

  await server.connect(new StdioServerTransport())
  log(
    owned
      ? `stdio session started; also serving ${mcpUrl(config)}`
      : 'stdio session started (proxy)',
  )

  await new Promise<void>(resolve => {
    process.stdin.once('end', resolve)
    process.stdin.once('close', resolve)
  })
  await server.close()
  await owned?.close()
}

/** Polls the other bridge's status: a changed catalogue is told to the client, a silence taken over. */
async function watchRemote(
  config: BridgeConfig,
  log: (line: string) => void,
  notify: () => Promise<void>,
  takeOver: () => Promise<boolean>,
  owning: () => boolean,
) {
  let last: string | null = null
  const headers: Record<string, string> = config.token
    ? { authorization: `Bearer ${config.token}` }
    : {}

  const poll = async () => {
    if (owning()) return
    try {
      const response = await fetch(statusUrl(config), { headers })
      const body: unknown = response.ok ? await response.json() : null
      const status = typeof body === 'object' && body !== null ? Object.entries(body) : []
      const fields = new Map(status)
      if (fields.get('bridge') !== BRIDGE_ID) {
        if (last !== 'foreign')
          log(
            `port ${config.port} is held by something that is not a Trillion3D bridge (HTTP ${response.status})`,
          )
        last = 'foreign'
        return
      }
      const catalogue = String(fields.get('catalogue'))
      if (last !== null && last !== catalogue) await notify()
      last = catalogue
    } catch (error) {
      if (!(await takeOver()))
        log(`the bridge on port ${config.port} does not answer: ${String(error)}`)
    }
  }

  await poll()
  if (!owning()) log(`proxying to the bridge already running at ${mcpUrl(config)}`)
  const timer = setInterval(() => {
    if (owning()) return clearInterval(timer)
    void poll()
  }, POLL_MS)
  timer.unref()
}
