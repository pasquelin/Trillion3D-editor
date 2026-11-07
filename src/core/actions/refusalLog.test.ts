import { beforeEach, describe, expect, it } from 'vitest'
import { z } from 'zod'
import { beginEditGesture, endEditGesture } from '@/core/gesture'
import { clearLog, useLogStore } from '@/stores/editor'
import { act, defineAction, registerActions, runAction, runPart } from './registry'

/** A control that does nothing says why, whichever runner its handler picked. */

const tick = () => new Promise(resolve => setTimeout(resolve, 0))

registerActions([
  defineAction({
    name: 'test.locked',
    title: 'actions.level.updateActor',
    description: 'Always refused, as an edit of a locked layer is.',
    input: z.object({}),
    risk: 'edit',
    run: () => {
      throw new Error('The layer is locked')
    },
  }),
  defineAction({
    name: 'test.lockedRead',
    title: 'actions.level.updateActor',
    description: 'A view switch refused: nothing to follow.',
    input: z.object({}),
    risk: 'read',
    unavailable: () => 'Nothing selected to follow',
    run: () => null,
  }),
  defineAction({
    name: 'test.later',
    title: 'actions.level.updateActor',
    description: 'Runs test.locked after an await, as a composite action reads a file first.',
    input: z.object({}),
    risk: 'edit',
    run: async (_input, source) => {
      await tick()
      await runPart('test.locked', {}, source)
    },
  }),
  defineAction({
    name: 'test.relay',
    title: 'actions.level.updateActor',
    description: 'Runs test.locked and passes its refusal on, as a composite action does.',
    input: z.object({}),
    risk: 'edit',
    run: async () => {
      const inner = await runAction('test.locked', {})
      if (!inner.ok) throw new Error(inner.error)
    },
  }),
])

const warnings = () =>
  useLogStore
    .getState()
    .entries.filter(entry => entry.level === 'warn')
    .map(entry => `${entry.source}: ${entry.text}`)

describe('what a refused action asked from the interface leaves in the Output Log', () => {
  beforeEach(() => clearLog())

  it('says why a click through act was refused', async () => {
    act('test.locked')
    await tick()
    expect(warnings()).toEqual(['test.locked: The layer is locked'])
  })

  it('says it for a menu row and a key too, and for a view switch', async () => {
    act('test.lockedRead', {}, 'menu')
    act('test.lockedRead', {}, 'shortcut')
    await tick()
    expect(warnings()).toEqual([
      'test.lockedRead: Nothing selected to follow',
      'test.lockedRead: Nothing selected to follow',
    ])
  })

  it('says it once when the refusal came from an action the asked one ran', async () => {
    act('test.relay')
    await tick()
    expect(warnings()).toEqual(['test.relay: The layer is locked'])
  })

  it('says it for a run a handler awaits for its answer, the save behind a close among them', async () => {
    expect((await runAction('test.locked', {}, 'ui')).ok).toBe(false)
    expect(warnings()).toEqual(['test.locked: The layer is locked'])
  })

  it('says it once when the part was run after an await', async () => {
    await runAction('test.later', {}, 'menu')
    expect(warnings()).toEqual(['test.later: The layer is locked'])
  })

  it('says a scrub’s refusal once for the whole gesture, and again on the next one', async () => {
    beginEditGesture()
    act('test.locked')
    act('test.locked')
    await tick()
    endEditGesture()
    beginEditGesture()
    act('test.locked')
    await tick()
    endEditGesture()
    expect(warnings()).toHaveLength(2)
  })

  it('leaves an agent’s refusal to its own answer, a part it ran included', async () => {
    await runAction('test.locked', {}, 'mcp')
    await runAction('test.relay', {}, 'mcp')
    await runAction('test.later', {}, 'mcp')
    expect(warnings()).toEqual([])
  })
})
