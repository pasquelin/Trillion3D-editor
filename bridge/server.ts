/**
 * The MCP bridge: AI agents on one side, the Trillion3D Editor page on the other.
 *
 *   pnpm bridge   HTTP: agents connect to http://127.0.0.1:5198/mcp (Streamable HTTP, stateless)
 *   pnpm mcp      stdio: an agent spawns it (`claude mcp add trillion3d -- pnpm --silent mcp`)
 *
 * The editor page (http://localhost:5199) connects to ws://127.0.0.1:5198/editor by itself.
 * Environment: T3D_BRIDGE_PORT (5198), T3D_BRIDGE_TOKEN (none: required as a Bearer token when
 * set), T3D_EDITOR_ORIGINS (more page origins, comma separated), T3D_CALL_TIMEOUT_MS (60000, the least),
 * TRILLION3D_COMPILER_BIN (the model compiler; default: the engine checkout's release build).
 * See src/mcp/protocol.ts for the editor wire and docs/en/mcp.md for client setup.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { siteOrigin } from './access.ts'
import { findCompiler } from './compile.ts'
import {
  isPortTaken,
  originFlags,
  mcpUrl,
  readConfig,
  startBridge,
  statusUrl,
  type RunningBridge,
} from './http.ts'
import { EDITOR_URL } from '../src/mcp/protocol.ts'
import { runStdio } from './stdio.ts'

const stdio = process.argv.includes('--stdio')
const manifest: { version: string; trillion3d?: { repository?: string } } = JSON.parse(
  readFileSync(resolve(import.meta.dirname, '../package.json'), 'utf8'),
)
const version = manifest.version
const config = readConfig(
  process.env,
  findCompiler(process.env, manifest.trillion3d?.repository ?? null),
  process.argv.slice(2),
)

// In stdio mode stdout carries the protocol, so not one log line may go there.
const out = stdio ? process.stderr : process.stdout
const log = (line: string) =>
  out.write(`[t3d-bridge ${new Date().toISOString().slice(11, 19)}] ${line}\n`)

for (const asked of originFlags(process.argv.slice(2)))
  if (siteOrigin(asked) === null) log(`--origin ${asked} is not an http(s) address: ignored`)

if (config.raisedTimeoutMs !== null)
  log(
    `T3D_CALL_TIMEOUT_MS=${config.raisedTimeoutMs} is under the editor's own waits: calls wait ${config.timeoutMs} ms`,
  )

const start = () => startBridge(config, version, log)

async function tryStart(): Promise<RunningBridge | null> {
  try {
    return await start()
  } catch (error) {
    if (isPortTaken(error)) return null
    throw error
  }
}

function banner() {
  const lines = [
    `Trillion3D MCP bridge ${version}`,
    `  MCP (agents)     ${mcpUrl(config)}${config.token ? '   (Bearer token required: T3D_BRIDGE_TOKEN)' : ''}`,
    `  editor page      ${config.editorUrl}${config.editorUrl === EDITOR_URL ? '  (pnpm dev)' : ''} connects to ws://127.0.0.1:${config.port}/editor`,
    `  pages let in     ${config.editorOrigins.join(', ')}`,
    `  Claude Code      claude mcp add --transport http trillion3d ${mcpUrl(config)}`,
    `  status           ${statusUrl(config)}`,
    `  model compiler   ${config.compiler ?? 'not found (pnpm run build:native in the Trillion3D checkout, or TRILLION3D_COMPILER_BIN)'}`,
  ]
  out.write(`${lines.join('\n')}\n`)
}

const bridge = await tryStart()

if (!stdio && !bridge) {
  log(
    `port ${config.port} is already in use: a bridge is probably running already (see ${statusUrl(config)}).` +
      ' Stop it, or set T3D_BRIDGE_PORT.',
  )
  process.exit(1)
}

const shutdown = async () => {
  await bridge?.close()
  process.exit(0)
}
process.once('SIGINT', () => void shutdown())
process.once('SIGTERM', () => void shutdown())

if (stdio) {
  await runStdio({ config, version, log, owned: bridge, start })
  process.exit(0)
} else {
  banner()
  log(bridge?.hub.status().connected ? 'editor connected' : 'waiting for the editor page…')
}
