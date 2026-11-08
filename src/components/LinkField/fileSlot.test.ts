import { afterEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { PICTURES } from '@shared/domain/asset'
import { defineAction, registerActions } from '@/core/actions/registry'
import { registerAssetPicker } from '@/features/shell/assetPicker'
import { i18n } from '@/i18n/i18n'
import { fileSlot, PICTURE_WORDS } from './fileSlot'

const writeLog = vi.hoisted(() => vi.fn())
vi.mock('@/stores/editor', async importOriginal => ({
  ...(await importOriginal<typeof import('@/stores/editor')>()),
  writeLog,
}))

let release = (): void => undefined

afterEach(() => {
  release()
  writeLog.mockReset()
})

/** A picker window that answers when the test says, and the slot's browse pressed under `aim`. */
function browsing(aim: { held: boolean }) {
  let answer: (path: string | null) => void = () => undefined
  release = registerAssetPicker(() => new Promise(resolve => (answer = resolve)))
  const onChange = vi.fn()
  const slot = fileSlot(i18n.t, PICTURE_WORDS, {
    label: 'Base Color',
    value: null,
    accepts: PICTURES,
    onChange,
    aimAt: () => () => aim.held,
  })
  slot.browse?.run()
  return { onChange, answer: (path: string | null) => answer(path) }
}

describe('the picker window a file slot opens', () => {
  it('lands its answer while the slot is still aimed where it was pressed', async () => {
    const { onChange, answer } = browsing({ held: true })

    answer('Images/moss.png')

    await vi.waitFor(() => expect(onChange).toHaveBeenCalledWith('Images/moss.png'))
  })

  it('lands nothing once what the slot was aimed at is gone, and says so', async () => {
    const aim = { held: true }
    const { onChange, answer } = browsing(aim)

    aim.held = false
    answer('Images/moss.png')

    await vi.waitFor(() =>
      expect(writeLog).toHaveBeenCalledWith(
        'warning',
        'level',
        i18n.t('content.log.dropMissed', { name: 'moss.png' }),
      ),
    )
    expect(onChange).not.toHaveBeenCalled()
  })

  it('takes the window called off as no choice at all', async () => {
    const { onChange, answer } = browsing({ held: true })

    answer(null)
    // A task later, every microtask the answer resolves through has run.
    await new Promise(resolve => setTimeout(resolve, 0))

    expect(onChange).not.toHaveBeenCalled()
    expect(writeLog).not.toHaveBeenCalled()
  })
})

describe('a new file made for a slot', () => {
  it('is made by the slot’s action, named after it, then put in it', async () => {
    const asked: unknown[] = []
    registerActions([
      defineAction({
        name: 'image.create',
        title: 'actions.image.create',
        description: 'Records what a slot asks of it.',
        input: z.object({ name: z.string(), template: z.string().optional() }),
        risk: 'files',
        run: async input => {
          asked.push(input)
          return { path: 'Images/Sky.png' }
        },
      }),
    ])
    const onChange = vi.fn()
    const slot = fileSlot(i18n.t, PICTURE_WORDS, {
      label: 'Sky',
      value: null,
      accepts: PICTURES,
      onChange,
      aimAt: () => () => true,
      template: 'sky',
    })

    slot.create?.run()

    await vi.waitFor(() => expect(onChange).toHaveBeenCalledWith('Images/Sky.png'))
    expect(asked).toEqual([{ name: 'Sky', template: 'sky' }])
  })
})
