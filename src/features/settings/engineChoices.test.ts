// @vitest-environment jsdom
import type { TFunction } from 'i18next'
import { describe, expect, it } from 'vitest'
import type { EngineSchema } from '@/engine/engineSchema'
import { engineChoices } from './engineChoices'
import { TRANSLATIONS } from '@/i18n'
import { isRecord } from '@shared/guards'
import type { Language } from '@shared/i18n/languages'
import schemaText from '../../../public/engine/schema.json?raw'
import { COMMON_VALUES, fieldChoice, fieldWords } from './fieldWords'

/** The schema the editor fetches, as `pnpm engine:schema` wrote it from the engine's tables. */
const schema: EngineSchema = JSON.parse(schemaText)

/** What `t` answers from a language's bundle: the text at a dotted key, nothing for a key it has not. */
function translator(code: Language): TFunction {
  // Widened, not cast: the bundle's inferred type has no index signature.
  const bundle: unknown = TRANSLATIONS[code]
  return textOf(bundle)
}

function textOf(bundle: unknown): TFunction {
  const lookup = (key: string): string => {
    const found = key
      .split('.')
      .reduce<unknown>((node, part) => (isRecord(node) ? node[part] : undefined), bundle)
    return typeof found === 'string' ? found : ''
  }
  // `fieldChoice` asks with a key and a `defaultValue` of nothing, and wants the text or nothing.
  return lookup as unknown as TFunction
}

describe('the words of the engine menus', () => {
  const choices = engineChoices(schema)

  it('finds the menus of both screens', () => {
    expect(choices.some(choice => choice.surface === 'settings')).toBe(true)
    expect(choices.some(choice => choice.surface === 'details')).toBe(true)
  })

  for (const language of ['fr', 'en'] as const) {
    it(`gives every value of every menu a word in ${language}`, () => {
      const t = translator(language)
      const bare = choices.flatMap(({ scope, field, values }) => {
        const { valuePrefix } = fieldWords(scope)
        return values
          .filter(
            value => !t(`${valuePrefix}.${field}.${value}`) && !t(`${COMMON_VALUES}.${value}`),
          )
          .map(value => `${scope}.${field}.${value}`)
      })
      expect(bare).toEqual([])
    })

    it(`does not cite a raw value in the sentence of a menu in ${language}`, () => {
      const t = translator(language)
      const cited = choices.flatMap(({ scope, field, values }) => {
        const sentence = t(`${fieldWords(scope).hintPrefix}.${field}`)
        return values
          .filter(value => /[A-Z0-9-]/.test(value) && value.length > 2)
          .filter(value => new RegExp(`(?<![\\w-])${value}(?![\\w-])`).test(sentence))
          .map(value => `${scope}.${field}.${value}`)
      })
      expect(cited).toEqual([])
    })
  }

  it('lets a field’s own word win over the shared one, and falls back to the stored value', () => {
    const t = textOf({
      engineFields: {
        values: { world: { quality: { high: 'Own' } } },
        commonValues: { high: 'Shared', low: 'Bas' },
      },
    })
    const words = fieldWords('world')
    expect(fieldChoice(t, 'quality', 'high', words)).toBe('Own')
    expect(fieldChoice(t, 'quality', 'low', words)).toBe('Bas')
    expect(fieldChoice(t, 'quality', 'strange', words)).toBe('strange')
  })
})
