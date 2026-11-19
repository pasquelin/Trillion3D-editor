// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { fireEvent, render, screen } from '@/testing/library-fixtures'
import { describe, expect, it, vi } from 'vitest'
import type { FieldSchema } from '@/engine/engineSchema'
import { i18n } from '@/i18n/i18n'
import { SchemaForm } from './SchemaForm'
import { NONE } from './schemaControl'

/**
 * A list a form draws item by item (`itemized`: a vehicle's differentials): its items, each a
 * section of its fields, one added from what its fields default to — none past the most the engine
 * takes —, one taken away, the list handed back whole and, emptied, back to the engine's own. And a
 * field whose null is the engine's « none » (`none`), offered beside its number.
 */

const differential: FieldSchema = {
  type: 'object',
  properties: {
    ratio: { type: 'number', default: 1 },
    left: { type: 'number' },
    limitedSlip: { type: 'number', none: true, default: 1.4 },
  },
}

const FIELDS: Record<string, FieldSchema> = {
  differentials: { type: 'array', itemized: true, items: differential, maxItems: 2 },
}

/** The form drawn, its list opened: folded on sight, its title opens it. */
const draw = (values: Record<string, unknown>) => {
  const changed = vi.fn()
  render(<SchemaForm fields={FIELDS} values={values} onChange={changed} scId="t" />)
  fireEvent.click(screen.getByText('Differentials'))
  return changed
}
const button = (key: string) => screen.getAllByRole('button', { name: i18n.t(key) })
const itemTitle = (index: number) => i18n.t('settings.items.item', { name: 'Differentials', index })
/** An item opened: folded on sight, its buttons are drawn only once it is. */
const open = (index: number) => fireEvent.click(screen.getByText(itemTitle(index)))

describe('a list drawn item by item', () => {
  it('names each item by the list and its rank', () => {
    draw({ differentials: [{ ratio: 3 }, { ratio: 2 }] })

    for (const index of [1, 2]) expect(screen.getByText(itemTitle(index))).toBeTruthy()
  })

  it('adds an item at the end, holding what its fields default to', () => {
    const changed = draw({ differentials: [{ ratio: 3 }] })
    const [add] = button('settings.items.add')
    if (add) fireEvent.click(add)

    expect(changed).toHaveBeenCalledWith('differentials', [
      { ratio: 3 },
      { ratio: 1, limitedSlip: 1.4 },
    ])
  })

  it('adds none past the most the engine takes, its button greyed', () => {
    const changed = draw({ differentials: [{ ratio: 3 }, { ratio: 2 }] })
    const [add] = button('settings.items.add')
    if (add) fireEvent.click(add)

    expect(add?.getAttribute('aria-disabled')).toBe('true')
    expect(changed).not.toHaveBeenCalled()
  })

  it('takes an item away, the rest kept in order', () => {
    const changed = draw({ differentials: [{ ratio: 3 }, { ratio: 2 }] })
    open(1)
    const [first] = button('settings.items.remove')
    if (first) fireEvent.click(first)

    expect(changed).toHaveBeenCalledWith('differentials', [{ ratio: 2 }])
  })

  it('hands back no list once the last item went: the engine’s own again', () => {
    const changed = draw({ differentials: [{ ratio: 3 }] })
    open(1)
    const [only] = button('settings.items.remove')
    if (only) fireEvent.click(only)

    expect(changed).toHaveBeenCalledWith('differentials', null)
  })

  it('writes an item’s « none » as the null the engine reads', () => {
    const changed = draw({ differentials: [{ ratio: 3 }] })
    open(1)
    const [none] = button('settings.none.label')
    if (none) fireEvent.click(none)

    expect(changed).toHaveBeenCalledWith('differentials', [{ ratio: 3, limitedSlip: null }])
  })
})

describe('a field whose null is the engine’s « none »', () => {
  const fields: Record<string, FieldSchema> = {
    tractionLimit: { type: 'number', none: true, default: 0.8 },
  }
  const drawField = (values: Record<string, unknown>) => {
    const changed = vi.fn()
    render(<SchemaForm fields={fields} values={values} onChange={changed} scId="t" />)
    const [none] = button('settings.none.label')
    return { changed, none }
  }

  it('hands back its none, apart from a reset', () => {
    const { changed, none } = drawField({})
    if (none) fireEvent.click(none)

    expect(none?.getAttribute('aria-pressed')).toBe('false')
    expect(changed).toHaveBeenCalledWith('tractionLimit', NONE)
  })

  it('reads a held null as its none, pressed, and goes back to the default from it', () => {
    const { changed, none } = drawField({ tractionLimit: null })
    if (none) fireEvent.click(none)

    expect(none?.getAttribute('aria-pressed')).toBe('true')
    expect(changed).toHaveBeenCalledWith('tractionLimit', null)
  })
})
