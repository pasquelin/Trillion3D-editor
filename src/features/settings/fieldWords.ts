import type { TFunction } from 'i18next'
import { wantEngineDescriptions, type FieldSchema } from '@/engine/engineSchema'
import { wantFieldWords } from '@/i18n/i18n'
import { FRAME_COST } from './frameCost'

/**
 * Where an engine field finds its words in the bundle (`engineFields.json`): its name under
 * `engineFields.labels.<scope>`, what it does under `engineFields.<scope>`, each completed by the
 * field's name. The scope is the field's place in `public/engine/schema.json` — `families.<family>`,
 * `world`, `objects.<class>`, `compiler`, `sky.<part>` — so a field the engine adds has one key.
 */
export type FieldWords = {
  scope: string
  labelPrefix: string
  hintPrefix: string
  /** Each choice of a menu, under `<valuePrefix>.<field>.<stored value>`. */
  valuePrefix: string
  /** What a choice with a non-obvious effect does, keyed the same way. */
  valueHintPrefix: string
  /** The name of each number of a list, under `<channelPrefix>.<field>.<index>`. */
  channelPrefix: string
  /** Where a word the bundle holds none of under this scope is read next (`itemWords`). */
  parent?: FieldWords
}

const scopes = new Map<string, FieldWords>()

/**
 * One object per scope, a field's own fields under `childScope`: a memoised form handed a new one
 * at each render would redraw whole.
 */
export function fieldWords(scope: string): FieldWords {
  const held = scopes.get(scope)
  if (held) return held
  const words = {
    scope,
    labelPrefix: `engineFields.labels.${scope}`,
    hintPrefix: `engineFields.${scope}`,
    valuePrefix: `engineFields.values.${scope}`,
    valueHintPrefix: `engineFields.valueHints.${scope}`,
    channelPrefix: `engineFields.channels.${scope}`,
  }
  scopes.set(scope, words)
  return words
}

/** The family a camera's post-process lists the vignette and sharpening under (`cameraPostProcess`):
 *  `world.vignette` and `world.sharpness`, which no family of the world's settings holds. */
export const POST_DISPLAY = 'display'

/**
 * Where a field of a camera's post-process of `family` finds its words: the world family's own, the
 * vignette and sharpening theirs (`cameraPost`) — as Details and « + Track » word them alike.
 */
export const postWords = (family: string | undefined): FieldWords =>
  fieldWords(family === undefined || family === POST_DISPLAY ? 'cameraPost' : `families.${family}`)

/** Where the fields of a field holding fields find their words: `<scope>.<field>Fields`. */
export const childScope = (scope: string, field: string): string => `${scope}.${field}Fields`

const items = new Map<string, FieldWords>()

/**
 * Where the fields of each item of the list `field` find their words: under `childScope`, else
 * under the list's own form — an item made of the form's own fields, a wheel's own spec of the
 * vehicle's, reads their words. One object per scope, as `fieldWords`.
 */
export function itemWords(words: FieldWords, field: string): FieldWords {
  const scope = childScope(words.scope, field)
  const held = items.get(scope)
  if (held) return held
  const own = { ...fieldWords(scope), parent: words }
  items.set(scope, own)
  return own
}

/** `key` under the prefix `pick` names of `words`, else of the words it falls back on; '' where
 *  the bundle holds it under none. */
function wordOf(
  t: TFunction,
  words: FieldWords,
  pick: (words: FieldWords) => string,
  key: string,
): string {
  for (let at: FieldWords | undefined = words; at; at = at.parent) {
    const said = t(`${pick(at)}.${key}`, { defaultValue: '' })
    if (said) return said
  }
  return ''
}

/** `bloomResolutionShare` → `Bloom resolution share`: a property name spelled out as words. */
export function labelOf(name: string): string {
  const words = name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/_/g, ' ')
    .toLowerCase()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/**
 * A field's name in the reader's language; the engine's, spelled out, where the bundle has none.
 * Asking is what fetches the words: they are not part of the start-up bundle.
 */
export function fieldLabel(t: TFunction, name: string, words?: FieldWords): string {
  if (!words) return labelOf(name)
  wantFieldWords()
  return wordOf(t, words, at => at.labelPrefix, name) || labelOf(name)
}

/** Where the words of the choices every field shares live (`off`, `high`, `auto`…). */
export const COMMON_VALUES = 'engineFields.commonValues'

/**
 * A menu's choice in the reader's language: the field's own word, else the word every field shares
 * for that value, else as stored. Only what is shown changes, never what is stored or sent.
 */
export function fieldChoice(
  t: TFunction,
  name: string,
  option: unknown,
  words?: FieldWords,
): string {
  const stored = String(option)
  if (!words) return stored
  wantFieldWords()
  return (
    wordOf(t, words, at => at.valuePrefix, `${name}.${stored}`) ||
    t(`${COMMON_VALUES}.${stored}`, { defaultValue: '' }) ||
    stored
  )
}

/** What the choice in hand does, where its name does not say it: none for most of them. */
export function fieldChoiceHint(
  t: TFunction,
  name: string,
  option: unknown,
  words?: FieldWords,
): string {
  if (!words || option === undefined) return ''
  wantFieldWords()
  return wordOf(t, words, at => at.valueHintPrefix, `${name}.${String(option)}`)
}

/** The name of one number of a list, where it has one: none says the row is not to be drawn. */
export function fieldChannel(
  t: TFunction,
  name: string,
  index: number,
  words?: FieldWords,
): string {
  if (!words) return ''
  wantFieldWords()
  return wordOf(t, words, at => at.channelPrefix, `${name}.${index}`)
}

/** What a field does in the reader's language, as the bundle words it under `words`; '' for none. */
export function fieldHintWord(t: TFunction, name: string, words: FieldWords): string {
  wantFieldWords()
  return wordOf(t, words, at => at.hintPrefix, name)
}

/** The words of a material's fields, which Details, the material editor and « + Track » share. */
export const MATERIAL_WORDS = fieldWords('objects.material')

/** What a field does in the reader's language, else the engine's own sentence; never its label. */
export function fieldHint(
  t: TFunction,
  name: string,
  schema: FieldSchema,
  words?: FieldWords,
): string | undefined {
  wantEngineDescriptions()
  const said = (words && fieldHintWord(t, name, words)) || schema.description?.trim()
  // A world setting alone: a field of an object may bear the same name.
  const cost = words?.scope.startsWith('families.') ? FRAME_COST[name] : undefined
  return [said, cost && t(`engineFields.frameCost.${cost}`)].filter(Boolean).join(' ') || undefined
}
