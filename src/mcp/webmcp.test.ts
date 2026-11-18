// @vitest-environment jsdom
import { z } from 'zod'
import { describe, expect, it } from 'vitest'
import { isRecord } from '@shared/guards'
import { defineAction, RefusalForPerson, registerActions } from '@/core/actions/registry'
import { useEditorStore } from '@/stores/editor'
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
  defineAction({
    name: 'ragdollAsset.testEcho',
    title: 'actions.editor.state',
    description: 'Answers what it is given.',
    input: z.object({}),
    risk: 'read',
    run: () => ({ echoed: true }),
  }),
])

/** `window.trillion3d.runAction`, as an agent in the page calls it. */
function pageRunAction(): (name: string, input: unknown) => Promise<unknown> {
  registerWebMcp()
  const automation: unknown = Reflect.get(window, 'trillion3d')
  if (!isRecord(automation) || typeof automation.runAction !== 'function')
    throw new Error('No window.trillion3d.runAction')
  const run = automation.runAction
  return (name, input) => Promise.resolve(run(name, input))
}

describe('WebMCP', () => {
  it('answers an agent a refusal without the lines a person is told', async () => {
    const result = await pageRunAction()('test.refuseToPerson', {})

    expect(result).toEqual({ ok: false, error: 'Refused, in English.' })
  })

  it('shows an action asked by an earlier name under the name it runs as', async () => {
    const result = await pageRunAction()('physicsAsset.testEcho', {})

    expect(result).toMatchObject({ ok: true })
    const shown = useEditorStore.getState().agentActivity ?? ''
    expect(shown).toContain('ragdollAsset.testEcho')
    expect(shown).not.toContain('physicsAsset')
  })
})
