import { describe, expect, it } from 'vitest'
import { encodeResult, parseBridgeMessage, parseEditorMessage } from './protocol'

const tool = {
  name: 'level_addActor',
  action: 'level.addActor',
  description: 'Adds one actor',
  inputSchema: { type: 'object' },
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: false,
  },
}

describe('parseEditorMessage', () => {
  it('reads a hello with its catalogue and editor', () => {
    const hello = {
      type: 'hello',
      protocol: 1,
      tools: [tool],
      editor: { version: '0.1.0', project: 'Demo', visible: false },
    }
    expect(parseEditorMessage(JSON.stringify(hello))).toEqual(hello)
  })

  it('drops a malformed tool, not the whole catalogue', () => {
    const text = JSON.stringify({
      type: 'tools',
      tools: [tool, { name: 'bad name!', action: 'x' }],
    })
    expect(parseEditorMessage(text)).toEqual({ type: 'tools', tools: [tool] })
  })

  it('refuses what is not a message', () => {
    expect(parseEditorMessage('not json')).toBeNull()
    expect(parseEditorMessage('[1,2]')).toBeNull()
    expect(
      parseEditorMessage(JSON.stringify({ type: 'result', id: 'c1', result: { ok: 'yes' } })),
    ).toBeNull()
  })

  it('reads a refusal as a result', () => {
    const text = JSON.stringify({
      type: 'result',
      id: 'c1',
      result: { ok: false, error: 'No level is open' },
    })
    expect(parseEditorMessage(text)).toEqual({
      type: 'result',
      id: 'c1',
      result: { ok: false, error: 'No level is open' },
    })
  })
})

describe('parseBridgeMessage', () => {
  it('reads a call, its input defaulting to an empty object', () => {
    expect(
      parseBridgeMessage(JSON.stringify({ type: 'call', id: 'c2', action: 'editor.state' })),
    ).toEqual({
      type: 'call',
      id: 'c2',
      action: 'editor.state',
      input: {},
    })
  })

  it('clamps a compile ratio between 0 and 1', () => {
    const text = JSON.stringify({
      type: 'compileProgress',
      jobId: 'j',
      phase: 'import',
      ratio: 1.4,
    })
    expect(parseBridgeMessage(text)).toMatchObject({ ratio: 1, completed: null, total: null })
  })

  it('refuses a compileDone whose files are malformed', () => {
    const text = JSON.stringify({
      type: 'compileDone',
      jobId: 'j',
      manifest: 'm',
      files: [{ path: 1 }],
    })
    expect(parseBridgeMessage(text)).toBeNull()
  })
})

describe('encodeResult', () => {
  it('turns a result that cannot be serialised into a refusal', () => {
    const cycle: Record<string, unknown> = {}
    cycle.self = cycle
    const message = JSON.parse(encodeResult('c3', { ok: true, data: cycle }))
    expect(message.result.ok).toBe(false)
    expect(message.result.error).toMatch(/could not be sent/)
  })
})
