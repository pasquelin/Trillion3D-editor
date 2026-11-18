import type { TFunction } from 'i18next'
import type { FieldSchema } from '@/engine/engineSchema'
import { FORMER_NAMES } from '@shared/legacyNames'
import { foldForSearch } from '@shared/text'
import { fieldHint, fieldLabel, labelOf, type FieldWords } from './fieldWords'

/** A property name as written and spelled out as words. */
const spelled = (name: string): string => `${labelOf(name)} ${name}`

/**
 * The names a field held before, by its name now, spelled once: a form's filter reads them on
 * every keystroke. Someone who learnt a setting under its old name finds it.
 */
const FORMER_WORDS: ReadonlyMap<string, string> = new Map(
  [...FORMER_NAMES].map(([name, formers]): [string, string] => [
    name,
    formers.map(spelled).join(' '),
  ]),
)

/**
 * What a search finds a schema field by, folded: the name and explanation the reader sees, then
 * the engine's own, in English — what its documentation says —, and the names the engine gave
 * it before. The settings window's search and a form's own filter both read it, so each finds
 * the fields the other does.
 */
export function fieldSearchText(
  t: TFunction,
  name: string,
  schema: FieldSchema,
  words?: FieldWords,
): string {
  return foldForSearch(
    `${fieldLabel(t, name, words)} ${fieldHint(t, name, schema, words) ?? ''} ${spelled(name)} ${schema.description ?? ''} ${FORMER_WORDS.get(name) ?? ''}`,
  )
}
