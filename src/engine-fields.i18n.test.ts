// @vitest-environment jsdom
// The settings' runs come with the window's registry, which reads the page's address.
import { describe, expect, it } from 'vitest'
import type { Object3D } from 'trillion3d'
import type { EngineSchema, FieldSchema } from '@/engine/engineSchema'
import { COMPILER_ITEMS } from '@/features/compile/compilerItems'
import { BRIDGE_FIELDS } from '@/features/compile/options'
import { bloomForms } from '@/features/details/bloomFields'
import { lensFields } from '@/features/details/lensFields'
import { motionBlurFields } from '@/features/details/motionBlurFields'
import { keyableFields } from '@/features/sequenceEditor/keyableFields'
import { keyedWords } from '@/features/sequenceEditor/trackWords'
import { childScope, COMMON_VALUES, fieldWords } from '@/features/settings/fieldWords'
import { isItemList, isSection, simpleOf } from '@/features/settings/schemaControl'
import { schemaRuns } from '@/features/settings/search'
import { TRANSLATIONS } from '@/i18n'
import { ENGLISH_COGNATES } from '@/i18n/englishCognates.testFixtures'
import { isRecord } from '@shared/guards'
import { LANGUAGES, type Language } from '@shared/i18n/languages'
import { createActor } from '@/model/factory'
import schemaText from '../public/engine/schema.json?raw'

/** The schema the editor fetches, as `pnpm engine:schema` wrote it from the engine's tables. */
const schema: EngineSchema = JSON.parse(schemaText)

function resolve(code: Language, key: string): unknown {
  // Widened, not cast: the bundle's inferred type has no index signature.
  const bundle: unknown = TRANSLATIONS[code]
  return key
    .split('.')
    .reduce<unknown>((current, part) => (isRecord(current) ? current[part] : undefined), bundle)
}

type Words = { label: string; hint: string }

const text = (code: Language, key: string): string => {
  const found = resolve(code, key)
  return typeof found === 'string' ? found.trim() : ''
}

/**
 * The keys a run's fields are read under. The Settings window's lines stop at a field — an
 * object there is typed as JSON — while Details' rows open one into its own fields, each named
 * under its parent's key, as `SchemaForm` looks them up; and a list of items into its item's
 * fields, each read under the list's key, else under the form's own where the bundle names it
 * there (`itemWords`: a wheel's own spec reads the vehicle's).
 */
function wordsOf(
  scope: string,
  fields: Record<string, FieldSchema>,
  opens: boolean,
  parent?: string,
): Words[] {
  const { labelPrefix, hintPrefix } = fieldWords(scope)
  return Object.entries(fields).flatMap(([name, field]) => {
    const own = { label: `${labelPrefix}.${name}`, hint: `${hintPrefix}.${name}` }
    const read =
      parent && text('fr', own.label) === '' ? wordsOf(parent, { [name]: field }, false) : [own]
    const simple = simpleOf(field)
    if (opens && isSection(simple))
      return [...read, ...wordsOf(childScope(scope, name), simple.properties, true)]
    if (opens && isItemList(simple))
      return [...read, ...wordsOf(childScope(scope, name), simple.items.properties, true, scope)]
    return read
  })
}

const bloom = bloomForms(schema)

/** The compiler's options a model's form draws: those the bridge fills are no one's to set. */
const modelOptions = ({ compiler }: EngineSchema) =>
  Object.fromEntries(
    Object.entries(compiler.properties).filter(([name]) => !BRIDGE_FIELDS.includes(name)),
  )

/**
 * Every engine field the editor draws: the Settings window's runs (the families, the world, the
 * physics world, the compiler), and Details' — each class of object, each part of the sky, a
 * ragdoll's.
 */
const DRAWN: readonly Words[] = [
  ...schemaRuns(schema).flatMap(run => wordsOf(run.scope, run.fields, false)),
  ...Object.entries(schema.objects).flatMap(([name, fields]) =>
    wordsOf(`objects.${name}`, fields, true),
  ),
  ...Object.entries(schema.sky).flatMap(([part, fields]) => wordsOf(`sky.${part}`, fields, true)),
  // The compiler's options as a model's own form opens them (`ModelOptionsForm`), down to the last.
  ...wordsOf('compiler', modelOptions(schema), true),
  // The scene's bloom, the settings of its convolution, and its motion blur, in its picture's Details.
  ...wordsOf('objects.bloom', bloom.method, true),
  ...wordsOf('objects.bloom', bloom.gaussian, true),
  ...wordsOf(childScope('objects.bloom', 'convolution'), bloom.convolution, true),
  ...wordsOf('objects.motionBlur', motionBlurFields(schema), true),
  // The lens of the scene's depth of field, in its picture's Details.
  ...wordsOf('objects.depthOfField', lensFields(schema), true),
  // A ragdoll's controls in Details, and its asset's part and joint in the ragdoll asset editor.
  ...Object.entries(schema.ragdoll).flatMap(([part, fields]) =>
    wordsOf(`ragdoll.${part}`, fields, true),
  ),
  // A loading distance's and an HLOD layer's fields (`PartitionGrids`, `HlodLayerFields`): every
  // field of their item, as their forms open them, those drawn on their own included.
  ...COMPILER_ITEMS.flatMap(({ words, fieldsOf }) =>
    wordsOf(words.scope, fieldsOf(schema.compiler.properties), true),
  ),
]

/**
 * A field the engine adds reaches the editor through `pnpm engine:schema` alone, and its row
 * draws at once — with the engine's English name and sentence. This is what says so.
 */
describe('every engine field the editor draws', () => {
  it('has a French name and a French explanation', () => {
    const missing = DRAWN.flatMap(({ label, hint }) =>
      [label, hint].filter(key => text('fr', key) === ''),
    )

    expect(missing).toEqual([])
  })

  // A tooltip that only repeats the label explains nothing.
  it('is explained by more than its own name', () => {
    const repeated = DRAWN.filter(
      ({ label, hint }) => text('fr', hint).toLowerCase() === text('fr', label).toLowerCase(),
    ).map(({ hint }) => hint)

    expect(repeated).toEqual([])
  })

  /**
   * `allLanguages.test.ts` says the same of every line of the editor; this says it of the engine
   * fields alone, so that one of them left in English is named here rather than among the rest.
   */
  it.each(LANGUAGES.map(language => language.code).filter(code => code !== 'fr' && code !== 'en'))(
    'reads in %s, not in the English it was written from',
    code => {
      const english = DRAWN.flatMap(({ label, hint }) => [label, hint]).filter(
        key =>
          text('fr', key) !== text('en', key) &&
          text(code, key) === text('en', key) &&
          !ENGLISH_COGNATES[code].includes(key),
      )

      expect(english).toEqual([])
    },
  )

  // A list shows its own words (`fieldChoice`): a sentence quoting the raw value names one not there.
  it('cites a choice by the word its list shows, in every language', () => {
    const QUOTED = /[«“„「]\s*([^»”“」«„「]+?)\s*[»”“」]/g
    const raw = LANGUAGES.flatMap(({ code }) =>
      DRAWN.flatMap(({ hint }) => {
        const said = resolve(code, hint)
        // Typed by hand, not picked: the sentence gives what to type.
        if (typeof said !== 'string' || hint.endsWith('.shadowShowStats')) return []
        const own = resolve(code, hint.replace('engineFields.', 'engineFields.values.'))
        const common = resolve(code, 'engineFields.commonValues')
        return [...said.matchAll(QUOTED)].flatMap(([, word = '']) => {
          const shown =
            (isRecord(own) ? own[word] : undefined) ?? (isRecord(common) ? common[word] : undefined)
          return typeof shown === 'string' && shown !== word ? [`${code} ${hint}: ${word}`] : []
        })
      }),
    )
    expect(raw).toEqual([])
  })

  // A schema read wrong would leave every check above green over nothing.
  it('reads the runs it names', () => {
    expect(DRAWN.length).toBeGreaterThan(2000)
  })
})

/**
 * Every engine setting a sequence keys (`keyableFields`): a light's, a camera's, and a mesh's under
 * each kind of material the engine has, worn as the viewport shows it.
 */
const KEYED = [
  ...keyableFields(schema, createActor('light')),
  ...keyableFields(schema, createActor('camera')),
  ...Object.keys(schema.objectDefaults?.reads?.Material?.kinds ?? {}).flatMap(kind => {
    // `as`: a stand-in for the mesh the viewport shows, wearing a material of that kind.
    const worn = { isMesh: true, material: { kind } } as unknown as Object3D
    return keyableFields(schema, createActor('mesh'), worn)
  }),
]

/** Each keyed field once, with the keys its words are read under. */
const KEYED_WORDS = [
  ...new Map(
    KEYED.map(field => {
      // Where « + Track » reads them (`keyedWords`): a camera's look's by its world family.
      const { labelPrefix, hintPrefix, valuePrefix } = keyedWords(field.target, field.field, schema)
      const words = {
        label: `${labelPrefix}.${field.field}`,
        hint: `${hintPrefix}.${field.field}`,
        options: (field.options ?? []).map(option => ({
          own: `${valuePrefix}.${field.field}.${option}`,
          common: `${COMMON_VALUES}.${option}`,
        })),
      }
      return [`${field.target}.${field.field}`, words]
    }),
  ).values(),
]

/**
 * « + Track » names every setting it lists as Details does, and the key form its options: a field
 * the engine adds, or a kind of material, reaches it through `pnpm engine:schema` alone.
 */
describe('every engine setting a sequence keys', () => {
  it.each<Language>(['fr', 'en'])('has a name and an explanation in %s', code => {
    const missing = KEYED_WORDS.flatMap(({ label, hint }) =>
      [label, hint].filter(key => text(code, key) === ''),
    )

    expect(missing).toEqual([])
  })

  it('is explained by more than its own name', () => {
    const repeated = KEYED_WORDS.filter(
      ({ label, hint }) => text('fr', hint).toLowerCase() === text('fr', label).toLowerCase(),
    ).map(({ hint }) => hint)

    expect(repeated).toEqual([])
  })

  it.each<Language>(['fr', 'en'])('names each option of a list in %s', code => {
    const unnamed = KEYED_WORDS.flatMap(({ options }) =>
      options.filter(({ own, common }) => text(code, own) === '' && text(code, common) === ''),
    ).map(({ own }) => own)

    expect(unnamed).toEqual([])
  })

  // A table read wrong would leave every check above green over nothing.
  it('reads the settings of every kind', () => {
    expect(KEYED_WORDS.length).toBeGreaterThan(200)
    expect(KEYED_WORDS.some(({ options }) => options.length > 0)).toBe(true)
  })
})
