import { describe, expect, it } from 'vitest'
import { catalogueKey, mcpTool, toolResult } from './results.ts'

describe('toolResult', () => {
  it('answers data as JSON text', () => {
    expect(toolResult({ ok: true, data: { id: 'a1' } })).toEqual({
      content: [{ type: 'text', text: '{"id":"a1"}' }],
    })
  })

  // `null` is an answer — no price, nothing armed — never « done ».
  it('keeps a null answer', () => {
    expect(toolResult({ ok: true, data: null }).content).toEqual([{ type: 'text', text: 'null' }])
  })

  it('answers a picture as image content, the rest beside it as text', () => {
    const result = toolResult({
      ok: true,
      data: { image: { data: 'QUJD', mimeType: 'image/jpeg' }, width: 64 },
    })
    expect(result.content).toEqual([
      { type: 'image', data: 'QUJD', mimeType: 'image/jpeg' },
      { type: 'text', text: '{"width":64}' },
    ])
  })

  it('answers a refusal as a tool error carrying its reason', () => {
    expect(toolResult({ ok: false, error: 'No level is open' })).toEqual({
      isError: true,
      content: [{ type: 'text', text: 'No level is open' }],
    })
  })

  it('does not take an image field that is not a picture for one', () => {
    const result = toolResult({ ok: true, data: { image: { data: 'x', mimeType: 'text/plain' } } })
    expect(result.content[0]).toMatchObject({ type: 'text' })
  })
})

describe('mcpTool', () => {
  it('drops the JSON Schema dialect and keeps the hints', () => {
    const tool = mcpTool({
      name: 'editor_state',
      action: 'editor.state',
      description: 'What the editor shows',
      inputSchema: {
        $schema: 'https://json-schema.org/draft/2020-12/schema',
        type: 'object',
        properties: {},
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    })
    expect(tool.inputSchema).toEqual({ type: 'object', properties: {} })
    expect(tool.annotations).toMatchObject({ readOnlyHint: true, openWorldHint: false })
  })
})

describe('catalogueKey', () => {
  it('changes when a description changes', () => {
    const tool = {
      name: 'a',
      action: 'a',
      description: 'one',
      inputSchema: {},
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    }
    expect(catalogueKey([tool])).not.toBe(catalogueKey([{ ...tool, description: 'two' }]))
  })
})
