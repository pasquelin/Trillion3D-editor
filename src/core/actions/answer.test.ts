import { beforeAll, describe, expect, it } from 'vitest'
import { z } from 'zod'
import {
  beginEditGesture,
  cancelHeldGesture,
  endEditGesture,
  heldEditGesture,
} from '@/core/gesture'
import { defineAction, registerActions, runAction } from './registry'

const answering = (value: unknown) =>
  defineAction({
    name: `answers.${String(value)}`,
    title: 'actions.level.save',
    description: 'Stands for an action answering this.',
    input: z.object({}),
    risk: 'read',
    run: () => value,
  })

let wrote = false
const writing = defineAction({
  name: 'answers.write',
  title: 'actions.level.save',
  description: 'Stands for an action writing files.',
  input: z.object({}),
  risk: 'files',
  run: () => {
    wrote = true
  },
})

beforeAll(() => registerActions([answering(null), answering(undefined), answering(0), writing]))

describe('what an action answers', () => {
  // No price, nothing armed: `null` says something, as the bridge reads it.
  it('keeps a null, which is an answer', async () => {
    expect(await runAction('answers.null')).toEqual({ ok: true, data: null })
    expect(await runAction('answers.0')).toEqual({ ok: true, data: 0 })
  })

  it('is done without running when a ⌘Z cancelled the gesture it was asked in', async () => {
    beginEditGesture()
    const gesture = heldEditGesture()
    cancelHeldGesture()
    endEditGesture()

    expect(await runAction('answers.write', {}, 'ui', gesture)).toEqual({
      ok: true,
      data: { done: true },
    })
    expect(wrote).toBe(false)
  })

  it('is done when it returned nothing', async () => {
    expect(await runAction('answers.undefined')).toEqual({ ok: true, data: { done: true } })
  })
})
