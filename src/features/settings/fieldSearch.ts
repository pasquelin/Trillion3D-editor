import type { TFunction } from 'i18next'
import type { FieldSchema } from '@/engine/engineSchema'
import { foldForSearch } from '@shared/text'
import { fieldHint, fieldLabel, labelOf, type FieldWords } from './fieldWords'

/**
 * What a search finds a schema field by, folded: the name and explanation the reader sees, then
 * the engine's own, in English — what its documentation says. The settings window's search and a
 * form's own filter both read it, so each finds the fields the other does.
 */
export function fieldSearchText(
  t: TFunction,
  name: string,
  schema: FieldSchema,
  words?: FieldWords,
): string {
  return foldForSearch(
    `${fieldLabel(t, name, words)} ${fieldHint(t, name, schema, words) ?? ''} ${labelOf(name)} ${name} ${schema.description ?? ''}`,
  )
}
