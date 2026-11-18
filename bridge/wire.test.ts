import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { afterEach, describe, expect, it } from 'vitest'
import { WebSocket } from 'ws'
import { readConfig, startBridge, type RunningBridge } from './http.ts'
import { parseBridgeMessage } from '../src/mcp/protocol.ts'

/** The bridge end to end on real sockets: an SDK client on one side, a page's socket on the other. */

let bridge: RunningBridge | null = null
const sockets: WebSocket[] = []

afterEach(async () => {
  for (const socket of sockets.splice(0)) socket.close()
  await bridge?.close()
  bridge = null
})

async function start() {
  const config = { ...readConfig({}, null), port: 0, cachePath: null, timeoutMs: 2000 }
  bridge = await startBridge(config, 'test', () => {})
  return bridge
}

const TOOL = {
  name: 'level_addActor',
  action: 'level.addActor',
  description: 'Adds one actor',
  inputSchema: {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    type: 'object',
    properties: { kind: { type: 'string' } },
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
}

/** A fake editor page: says hello, answers each call with `answer`. */
function editor(
  port: number,
  answer: (action: string, input: unknown) => unknown,
  origin = 'http://localhost:5199',
  visible = true,
) {
  return new Promise<WebSocket>((resolve, reject) => {
    const socket = new WebSocket(`ws://127.0.0.1:${port}/editor`, { origin })
    sockets.push(socket)
    socket.on('error', reject)
    socket.on('unexpected-response', (_request, response) =>
      reject(new Error(`HTTP ${response.statusCode}`)),
    )
    socket.on('open', () =>
      socket.send(
        JSON.stringify({
          type: 'hello',
          protocol: 1,
          tools: [TOOL],
          editor: { version: 't', project: 'Demo', visible },
        }),
      ),
    )
    socket.on('close', code => reject(new Error(`closed ${code}`)))
    socket.on('message', raw => {
      const message = parseBridgeMessage(String(raw))
      if (message?.type === 'welcome') resolve(socket)
      if (message?.type === 'call') {
        const data = answer(message.action, message.input)
        socket.send(
          JSON.stringify({
            type: 'result',
            id: message.id,
            result: data instanceof Error ? { ok: false, error: data.message } : { ok: true, data },
          }),
        )
      }
    })
  })
}

async function client(port: number) {
  const mcp = new Client({ name: 'test', version: '1' })
  await mcp.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/mcp`)))
  return mcp
}

describe('the bridge on the wire', () => {
  it('lists the editor tools beside its own and runs a call in the page', async () => {
    const { port } = await start()
    await editor(port, (action, input) => ({ ran: action, input }))
    const mcp = await client(port)
    const { tools } = await mcp.listTools()
    expect(tools.map(tool => tool.name)).toEqual([
      'bridge_status',
      'bridge_editor_url',
      'level_addActor',
    ])
    const result = await mcp.callTool({ name: 'level_addActor', arguments: { kind: 'mesh' } })
    expect(result.content).toEqual([
      { type: 'text', text: '{"ran":"level.addActor","input":{"kind":"mesh"}}' },
    ])
    await mcp.close()
  })

  it('hands the page a tool name its catalogue does not list, as it was sent', async () => {
    // The page runs an earlier name under the one it took (`currentActionName`): the bridge must
    // not refuse it first.
    const { port } = await start()
    await editor(port, action => ({ ran: action }))
    const mcp = await client(port)
    const result = await mcp.callTool({ name: 'physicsAsset_create', arguments: {} })
    expect(result.content).toEqual([{ type: 'text', text: '{"ran":"physicsAsset_create"}' }])
    await mcp.close()
  })

  it('answers a refusal as a tool error', async () => {
    const { port } = await start()
    await editor(port, () => new Error('No level is open'))
    const mcp = await client(port)
    const result = await mcp.callTool({ name: 'level_addActor', arguments: {} })
    expect(result.isError).toBe(true)
    expect(result.content).toEqual([{ type: 'text', text: 'No level is open' }])
    await mcp.close()
  })

  it('tells the agent to open the editor when none is connected', async () => {
    const { port, hub } = await start()
    const mcp = await client(port)
    const started = Date.now()
    const result = await mcp.callTool({ name: 'level_addActor', arguments: {} })
    expect(result.isError).toBe(true)
    expect(JSON.stringify(result.content)).toMatch(/localhost:5199/)
    expect(Date.now() - started).toBeGreaterThanOrEqual(4000)
    expect(hub.status().connected).toBe(false)
    await mcp.close()
  }, 15_000)

  it('refuses a page of another origin', async () => {
    const { port } = await start()
    await expect(editor(port, () => null, 'https://evil.example')).rejects.toThrow(/403/)
  })

  it('hands the bridge to the newest page', async () => {
    const { port } = await start()
    const first = await editor(port, () => 'first')
    const closed = new Promise<number>(resolve => first.on('close', code => resolve(code)))
    await editor(port, () => 'second')
    expect(await closed).toBe(4000)
    const mcp = await client(port)
    const result = await mcp.callTool({ name: 'level_addActor', arguments: {} })
    expect(result.content).toEqual([{ type: 'text', text: 'second' }])
    await mcp.close()
  })

  it('keeps a hidden page from taking the bridge from a shown one', async () => {
    const { port } = await start()
    await editor(port, () => 'shown')
    await expect(editor(port, () => 'hidden', 'http://localhost:5199', false)).rejects.toThrow(
      /4002/,
    )
    const mcp = await client(port)
    const result = await mcp.callTool({ name: 'level_addActor', arguments: {} })
    expect(result.content).toEqual([{ type: 'text', text: 'shown' }])
    await mcp.close()
  })

  it('times a silent page out with a clear reason', async () => {
    const { port } = await start()
    const socket = await editor(port, () => null)
    socket.removeAllListeners('message')
    const mcp = await client(port)
    const result = await mcp.callTool({ name: 'level_addActor', arguments: {} })
    expect(result.isError).toBe(true)
    expect(JSON.stringify(result.content)).toMatch(/no answer from the editor within 2 s/)
    await mcp.close()
  })
})
