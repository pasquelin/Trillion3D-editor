import { describe, expect, it } from 'vitest'
import { TRANSLATIONS } from '@/i18n'
import { isRecord } from '@shared/guards'
import { entryHelpKey, menuRows, MENUS } from './menus'

function text(language: 'fr' | 'en', key: string): unknown {
  return key
    .split('.')
    .reduce<unknown>(
      (current, part) => (isRecord(current) ? current[part] : undefined),
      TRANSLATIONS[language],
    )
}

const ROWS = MENUS.flatMap(menuRows)

/**
 * The studio's menu rows require a tooltip that is not their label (`MenuRow.tip`,
 * `ContextMenuAction.tooltip`): a row that tips its own name says nothing.
 */
describe('menu rows', () => {
  it.each(ROWS.map(row => [row.label, row]))('%s explains what it does', (_, row) => {
    const key = entryHelpKey(row)

    expect(key).toBeDefined()
    for (const language of ['fr', 'en'] satisfies ('fr' | 'en')[]) {
      const help = text(language, key ?? '')
      expect(typeof help).toBe('string')
      expect(help).not.toBe(text(language, row.label))
    }
  })
})
