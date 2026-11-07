import { isLocalPage } from '@/mcp/bridgeClient'

/** The bridge of this checkout, over HTTP (`pnpm bridge`). */
const BRIDGE_URL = 'http://127.0.0.1:5198/mcp'
/** The bridge as npm publishes it, for a visitor of the published site (`packages/trillion3d-mcp`). */
const BRIDGE_PACKAGE = '@pasquelin/trillion3d-mcp'

/**
 * How a client reaches this page, in the two shapes clients take it: a command line, and the
 * block a client that reads a file wants. On the developer's machine, the bridge of this checkout;
 * on the published site, a bridge each visitor's own Claude starts, which lets in this site's
 * address only — so the line carries it, read off the page itself.
 */
export function mcpCommand(): string {
  return isLocalPage()
    ? `claude mcp add --transport http trillion3d ${BRIDGE_URL}`
    : `claude mcp add trillion3d -- npx -y ${BRIDGE_PACKAGE} --stdio --origin ${location.origin}`
}

export function mcpConfig(): string {
  const server = isLocalPage()
    ? { url: BRIDGE_URL }
    : { command: 'npx', args: ['-y', BRIDGE_PACKAGE, '--stdio', '--origin', location.origin] }
  return JSON.stringify({ mcpServers: { trillion3d: server } }, null, 2)
}
