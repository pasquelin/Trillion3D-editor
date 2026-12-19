import { describe, expect, it } from 'vitest'
import { TRANSLATIONS } from '@/i18n'
import { isRecord } from '@shared/guards'
import { LANGUAGES } from '@shared/i18n/languages'
import { START_TIPS, tipOrder } from './startTips'

/** A random draw that always gives the same numbers, for an order that can be written down. */
const seeded = (seed: number) => () => {
  seed = (seed * 16807) % 2147483647
  return seed / 2147483647
}

describe('the start screen’s tips', () => {
  it('are the tips of the bundles, in their order', () => {
    const tips: unknown = TRANSLATIONS.fr.editorStart.tips
    expect(isRecord(tips) && Object.keys(tips)).toEqual(START_TIPS)
  })

  it('each have a title and two sentences, in every language', () => {
    for (const { code } of LANGUAGES) {
      const tips: unknown = TRANSLATIONS[code].editorStart.tips
      for (const tip of START_TIPS) {
        const said: unknown = isRecord(tips) ? tips[tip] : undefined
        expect(
          isRecord(said) && typeof said.title === 'string' && said.title,
          `${code} ${tip}`,
        ).toBeTruthy()
        expect(
          isRecord(said) && typeof said.body === 'string' && said.body,
          `${code} ${tip}`,
        ).toBeTruthy()
      }
    }
  })
})

describe('the order the tips turn in', () => {
  it('gives every tip once', () => {
    const order = tipOrder(null, seeded(7))
    expect([...order].sort()).toEqual([...START_TIPS].sort())
  })

  it('begins with the tip the page already shows, the others after it', () => {
    const order = tipOrder('quadView', seeded(7))
    expect(order[0]).toBe('quadView')
    expect([...order].sort()).toEqual([...START_TIPS].sort())
  })

  it('draws a new order each time, rather than the bundles’ one', () => {
    const first = tipOrder(null, seeded(7))
    const second = tipOrder(null, seeded(11))
    expect(first).not.toEqual(START_TIPS)
    expect(second).not.toEqual(first)
  })

  it('ignores a first tip that is no tip, as a page of another version may name', () => {
    const order = tipOrder('gone', seeded(7))
    expect([...order].sort()).toEqual([...START_TIPS].sort())
  })
})
