import type { TFunction } from 'i18next'
import { RENAMED } from '#engine/packages/sdk-core/src/contracts/renamedNames.ts'
import type { FieldSchema } from '@/engine/engineSchema'
import { foldForSearch } from '@shared/text'
import { fieldHint, fieldLabel, labelOf, type FieldWords } from './fieldWords'

/**
 * The names the engine gave a field before, by its name now: the engine's own table of renamed
 * fields (`RENAMED.key`), read in its checkout as it publishes none (docs/fr/ecarts-moteur.md
 * « Les anciens noms des réglages »). Someone who learnt a setting under its old name finds it.
 */
const FORMER_NAMES: ReadonlyMap<string, readonly string[]> = (() => {
  const formers = new Map<string, string[]>()
  for (const [old, name] of Object.entries(RENAMED.key)) {
    const known = formers.get(name)
    if (known) known.push(old)
    else formers.set(name, [old])
  }
  return formers
})()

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
  const former = (FORMER_NAMES.get(name) ?? []).map(old => `${labelOf(old)} ${old}`).join(' ')
  return foldForSearch(
    `${fieldLabel(t, name, words)} ${fieldHint(t, name, schema, words) ?? ''} ${labelOf(name)} ${name} ${schema.description ?? ''} ${former}`,
  )
}
