import type { CallToolResult, Tool } from '@modelcontextprotocol/sdk/types.js'
import type { WireResult, WireTool } from '../src/mcp/protocol.ts'
import { isPlainRecord } from '../src/shared/guards.ts'

/** The editor's words, in MCP's: tool descriptors out, action results back. Pure, for tests. */

/** An editor tool as `tools/list` lists it. `$schema` dropped: some clients refuse 2020-12. */
export function mcpTool(tool: WireTool): Tool {
  const { $schema: _dialect, ...schema } = tool.inputSchema
  return {
    name: tool.name,
    description: tool.description,
    inputSchema: { ...schema, type: 'object' },
    // The editor's own hints, `openWorldHint` included: a generation reaches a paid cloud.
    annotations: tool.annotations,
  }
}

type Image = { data: string; mimeType: string }

function imageOf(value: unknown): Image | null {
  if (!isPlainRecord(value)) return null
  const { data, mimeType } = value
  return typeof data === 'string' && typeof mimeType === 'string' && mimeType.startsWith('image/')
    ? { data, mimeType }
    : null
}

const text = (value: unknown): string => (typeof value === 'string' ? value : JSON.stringify(value))

/**
 * An action's result as MCP content: JSON text, a picture when the data carries
 * `{ image: { data, mimeType } }` (the viewport screenshot), and the refusal as a tool error.
 */
export function toolResult(result: WireResult): CallToolResult {
  if (!result.ok) return failure(result.error)
  const { data } = result
  if (isPlainRecord(data)) {
    const image = imageOf(data.image)
    if (image) {
      const { image: _picture, ...rest } = data
      const content: CallToolResult['content'] = [{ type: 'image', ...image }]
      if (Object.keys(rest).length) content.push({ type: 'text', text: text(rest) })
      return { content }
    }
  }
  // `null` is an answer (no price, nothing armed): « done » is the registry's word for no answer.
  return { content: [{ type: 'text', text: text(data) }] }
}

export function failure(message: string): CallToolResult {
  return { isError: true, content: [{ type: 'text', text: message }] }
}

/** A stable fingerprint of a catalogue, to tell whether `tools/list` changed. */
export function catalogueKey(tools: readonly WireTool[]): string {
  return JSON.stringify(tools.map(t => [t.name, t.description, t.inputSchema]))
}
