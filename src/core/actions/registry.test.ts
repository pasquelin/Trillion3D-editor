import { expect, it } from 'vitest'
import { z } from 'zod'
import { defineAction, registerActions } from './registry'

it('refuses an action declared twice', () => {
  const probe = defineAction({
    name: 'test.twice',
    title: 'actions.level.save',
    description: 'Stands for any action.',
    input: z.object({}),
    risk: 'read',
    run: () => null,
  })
  registerActions([probe])
  expect(() => registerActions([probe])).toThrow('action test.twice is declared twice')
})
