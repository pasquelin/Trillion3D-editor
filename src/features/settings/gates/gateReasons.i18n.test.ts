// @vitest-environment jsdom
// The settings' registry comes with these tables, and it reads the page's address.
import { describe, expect, it } from 'vitest'
import { TRANSLATIONS } from '@/i18n'
import { isRecord } from '@shared/guards'
import { GROUP_LEVEL_REASON } from './gate'
import { GATES } from './tables'
import { SESSION_NOTES } from './tables/sessionNotes'

const REASONS = [
  ...new Set([
    ...GATES.map(gate => gate.reason),
    ...Object.values(SESSION_NOTES),
    GROUP_LEVEL_REASON,
  ]),
]

function text(code: 'fr' | 'en', key: string): unknown {
  // Widened, not cast: the bundle's inferred type has no index signature.
  const bundle: unknown = TRANSLATIONS[code]
  return key
    .split('.')
    .reduce<unknown>((current, part) => (isRecord(current) ? current[part] : undefined), bundle)
}

describe('the reason a greyed line gives', () => {
  it.each(['fr', 'en'] as const)('has a sentence in %s, for every gate', code => {
    expect(REASONS.filter(key => typeof text(code, key) !== 'string')).toEqual([])
  })

  it('reads differently in French and in English', () => {
    expect(REASONS.filter(key => text('fr', key) === text('en', key))).toEqual([])
  })
})
