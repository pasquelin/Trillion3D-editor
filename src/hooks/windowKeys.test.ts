// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { defineAction, registerActions } from '@/core/actions/registry'
import { IS_MAC } from '@/helpers/platform'
import { windowKeys } from './useDocumentKeys'

const undo = vi.fn()

const pressUndo = (target: EventTarget = document.body) => {
  const event = new KeyboardEvent('keydown', {
    key: 'z',
    code: 'KeyZ',
    cancelable: true,
    bubbles: true,
    ...(IS_MAC ? { metaKey: true } : { ctrlKey: true }),
  })
  Object.defineProperty(event, 'target', { value: target })
  return event
}

const handler = windowKeys('Models/Hero', ['global', 'scene'], {
  'scene.undo': { action: 'test.windowUndo', input: { model: 'Hero' } },
})

beforeAll(() =>
  registerActions([
    defineAction({
      name: 'test.windowUndo',
      title: 'actions.test.windowUndo',
      description: 'A test double: only that the key reaches it.',
      input: z.object({ model: z.string(), path: z.string() }),
      risk: 'read',
      run: ({ model, path }) => void undo(model, path),
    }),
  ]),
)

describe('the keys of a window holding the keyboard', () => {
  it('runs the action of the command pressed, and keeps the browser from it', async () => {
    undo.mockClear()
    const event = pressUndo()

    handler(event)

    await vi.waitFor(() => expect(undo).toHaveBeenCalledWith('Hero', 'Models/Hero'))
    expect(event.defaultPrevented).toBe(true)
  })

  it('leaves a key it does not answer alone', () => {
    undo.mockClear()
    const event = new KeyboardEvent('keydown', { key: 'q', cancelable: true })

    handler(event)

    expect(undo).not.toHaveBeenCalled()
    expect(event.defaultPrevented).toBe(false)
  })
})
