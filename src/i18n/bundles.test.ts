import { expect, it } from 'vitest'
import { isRecord } from '@shared/guards'
import { TRANSLATIONS } from '.'

/** Every key, nested ones included, in the order the file writes them. */
function flatten(
  bundle: unknown,
  prefix = '',
  into = new Map<string, string>(),
): Map<string, string> {
  if (!isRecord(bundle)) return into

  for (const [name, value] of Object.entries(bundle)) {
    const key = prefix ? `${prefix}.${name}` : name
    if (isRecord(value)) flatten(value, key, into)
    else into.set(key, String(value))
  }

  return into
}

function orderOf(bundle: unknown, prefix = '', into: string[] = []): string[] {
  if (!isRecord(bundle)) return into

  for (const [name, value] of Object.entries(bundle)) {
    const key = prefix ? `${prefix}.${name}` : name
    into.push(key)
    if (isRecord(value)) orderOf(value, key, into)
  }

  return into
}

/** Ported from AI Desktop Studio's `shared/i18n/bundles.test.ts`: the two source languages. */
const CODES: ('fr' | 'en')[] = ['fr', 'en']

const BUNDLES: Record<'fr' | 'en', Map<string, string>> = {
  fr: flatten(TRANSLATIONS.fr),
  en: flatten(TRANSLATIONS.en),
}

const REFERENCE = BUNDLES.fr

// The typecheck only catches a bundle that MISSES a key: an extra one is still assignable.
it.each(CODES)('says the same things in %s as every other language', code => {
  expect([...BUNDLES[code].keys()].sort()).toEqual([...REFERENCE.keys()].sort())
})

/**
 * Same keys in the same places, so the two files can be read side by side — which is how a
 * translation is checked, and how a missing one is seen.
 */
it.each(CODES)('lists its keys in the same order as the others in %s', code => {
  expect(orderOf(TRANSLATIONS[code])).toEqual(orderOf(TRANSLATIONS.fr))
})

it.each(CODES)('leaves nothing blank in %s', code => {
  for (const [key, text] of BUNDLES[code]) {
    expect(text.trim(), `${key} is blank`).not.toBe('')
  }
})

/**
 * i18next walks dots. A group `scene` next to a key `scene.player` hides the key: the screen
 * prints the raw key while the sentence sits unused.
 */
function dottedCollisions(value: unknown, prefix = ''): string[] {
  if (!isRecord(value)) return []

  const names = Object.keys(value)
  const groups = new Set(names.filter(name => isRecord(value[name])))
  return [
    ...names.flatMap(name => {
      const dot = name.indexOf('.')
      if (dot < 0) return []
      return groups.has(name.slice(0, dot)) ? [`${prefix}${name}`] : []
    }),
    ...[...groups].flatMap(group => dottedCollisions(value[group], `${prefix}${group}.`)),
  ]
}

it.each(CODES)('does not nest a group under the same name as a dotted key in %s', code => {
  expect(dottedCollisions(TRANSLATIONS[code])).toEqual([])
})
