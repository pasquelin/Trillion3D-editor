// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { fireEvent, render, screen } from '@/testing/library-fixtures'
import { describe, expect, it, vi } from 'vitest'
import type { FieldSchema } from '@/engine/engineSchema'
import { i18n } from '@/i18n/i18n'
import { SchemaForm } from './SchemaForm'

/**
 * A list a form draws item by item (`itemized`: a vehicle's differentials): its items, each a
 * section of its fields, one added from what its fields default to, one taken away, the list
 * handed back whole and, emptied, back to the engine's own.
 */

const FIELDS: Record<string, FieldSchema> = {
  differentials: {
    type: 'array',
    itemized: true,
    items: {
      type: 'object',
      properties: {
        ratio: { type: 'number', default: 1 },
        left: { type: 'number' },
      },
    },
  },
}

/** The form drawn, its list opened: folded on sight, its title opens it. */
const draw = (values: Record<string, unknown>) => {
  const changed = vi.fn()
  render(<SchemaForm fields={FIELDS} values={values} onChange={changed} scId="t" />)
  fireEvent.click(screen.getByText('Differentials'))
  return changed
}
const button = (key: string) => screen.getAllByRole('button', { name: i18n.t(key) })

describe('a list drawn item by item', () => {
  it('names each item by the list and its rank', () => {
    draw({ differentials: [{ ratio: 3 }, { ratio: 2 }] })

    for (const index of [1, 2])
      expect(
        screen.getByText(i18n.t('settings.items.item', { name: 'Differentials', index })),
      ).toBeTruthy()
  })

  it('adds an item at the end, holding what its fields default to', () => {
    const changed = draw({ differentials: [{ ratio: 3 }] })
    const [add] = button('settings.items.add')
    if (add) fireEvent.click(add)

    expect(changed).toHaveBeenCalledWith('differentials', [{ ratio: 3 }, { ratio: 1 }])
  })

  it('takes an item away, the rest kept in order', () => {
    const changed = draw({ differentials: [{ ratio: 3 }, { ratio: 2 }] })
    const [first] = button('settings.items.remove')
    if (first) fireEvent.click(first)

    expect(changed).toHaveBeenCalledWith('differentials', [{ ratio: 2 }])
  })

  it('hands back no list once the last item went: the engine’s own again', () => {
    const changed = draw({ differentials: [{ ratio: 3 }] })
    const [only] = button('settings.items.remove')
    if (only) fireEvent.click(only)

    expect(changed).toHaveBeenCalledWith('differentials', null)
  })
})
