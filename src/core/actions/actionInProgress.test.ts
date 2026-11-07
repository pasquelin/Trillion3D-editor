import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { actionInProgress, defineAction, registerActions, runAction } from './registry'

/** What the Undo History names a step after: the action that asked for the edit. */

const tick = () => new Promise(resolve => setTimeout(resolve, 0))

registerActions([
  defineAction({
    name: 'test.outer',
    title: 'actions.level.updateActor',
    description: 'Runs test.inner, then reads who is running.',
    input: z.object({}),
    risk: 'edit',
    run: async () => {
      const seen = actionInProgress()?.name
      await runAction('test.inner', {})
      return seen
    },
  }),
  defineAction({
    name: 'test.inner',
    title: 'actions.level.updateActor',
    description: 'Reads who is running.',
    input: z.object({}),
    risk: 'edit',
    run: () => actionInProgress()?.name,
  }),
  defineAction({
    name: 'test.later',
    title: 'actions.level.updateActor',
    description:
      'Reads who is running after an await, as a document edit does once its file is read.',
    input: z.object({}),
    risk: 'edit',
    run: async () => {
      await tick()
      return actionInProgress()?.name
    },
  }),
])

describe('the action in progress', () => {
  it('is the outermost one while its run is on the stack', async () => {
    const outer = await runAction('test.outer', {})
    expect(outer).toEqual({ ok: true, data: 'test.outer' })
  })

  it('is still the editing action waiting for its answer, after an await', async () => {
    expect(await runAction('test.later', {})).toEqual({ ok: true, data: 'test.later' })
    expect(actionInProgress()).toBeNull()
  })
})
