// @vitest-environment jsdom
import { z } from 'zod'
import { describe, expect, it } from 'vitest'
import { isRecord } from '@shared/guards'
import { defineAction, RefusalForPerson, registerActions } from '@/core/actions/registry'
import { registerWebMcp } from './webmcp'

/** What an agent in the page is answered: the same wire as the bridge's, no person's lines. */

registerActions([
  defineAction({
    name: 'test.refuseToPerson',
    title: 'actions.editor.state',
    description: 'Refuses with a sentence for the agent and lines for a person.',
    input: z.object({}),
    risk: 'read',
    run: () => {
      throw new RefusalForPerson('Refused, in English.', ['Refusé, en français.'])
    },
  }),
])

describe('WebMCP', () => {
  it('answers an agent a refusal without the lines a person is told', async () => {
    registerWebMcp()
    const automation: unknown = Reflect.get(window, 'trillion3d')
    if (!isRecord(automation) || typeof automation.runAction !== 'function')
      throw new Error('No window.trillion3d.runAction')

    const result: unknown = await automation.runAction('test.refuseToPerson', {})

    expect(result).toEqual({ ok: false, error: 'Refused, in English.' })
  })
})
