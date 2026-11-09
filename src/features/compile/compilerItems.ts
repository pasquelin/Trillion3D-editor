import type { TFunction } from 'i18next'
import { useCallback, useMemo } from 'react'
import type { FieldSchema } from '@/engine/engineSchema'
import { fieldHint, fieldLabel, fieldWords, type FieldWords } from '@/features/settings/fieldWords'
import { HINT_LEFT } from '@/helpers/tooltip'
import { useEngineSchema } from '@/hooks/useEngineSchema'
import { useLatest } from '@/hooks/useLatest'
import { JsonValue } from '@/model/level'

/**
 * The compiler's lists whose items Details draws as forms — a loading distance (`partitionGrids`,
 * `PartitionGrids`) and an HLOD layer (`hlod.layers`, `HlodLayerFields`) —, each item's fields as
 * the compiler's schema gives them, and the scope their words live under (`fieldWords`): one
 * table for the forms, the menus' words (`engineChoices`) and the translation guard.
 */

type Fields = Record<string, FieldSchema>

/** One of these lists: where its words live, and its item's fields in the compiler's fields. */
type CompilerItem = { words: FieldWords; fieldsOf: (compiler: Fields) => Fields }

const itemFields = (list: FieldSchema | undefined): Fields => list?.items?.properties ?? {}

export const GRID_ITEM: CompilerItem = {
  words: fieldWords('compilerGrid'),
  fieldsOf: compiler => itemFields(compiler.partitionGrids),
}

export const LAYER_ITEM: CompilerItem = {
  words: fieldWords('compilerLayer'),
  fieldsOf: compiler => itemFields(compiler.hlod?.properties?.layers),
}

export const COMPILER_ITEMS: readonly CompilerItem[] = [GRID_ITEM, LAYER_ITEM]

/** The builders a layer's fields allow. */
export const buildersOf = (fields: Fields): string[] =>
  (fields.builder?.enum ?? []).filter(value => typeof value === 'string')

/**
 * A form of one item's fields, from the engine's schema: every field (`fields`, what the rows drawn
 * on their own find their words in) and the rest after them (`settings`). One object per schema:
 * the form's rows are memoised on it.
 */
export function useItemFields(item: CompilerItem, own: readonly string[]) {
  const schema = useEngineSchema()
  return useMemo(() => {
    const fields = schema ? item.fieldsOf(schema.compiler.properties) : {}
    return { fields, settings: schema ? fieldsBut(fields, own) : null }
  }, [item, own, schema])
}

/** A field a form draws on its own, worded as the schema form words the rest: name and hint. */
export const ownFieldWords = (t: TFunction, field: string, fields: Fields, words: FieldWords) => ({
  label: fieldLabel(t, field, words),
  hint: HINT_LEFT(fieldHint(t, field, fields[field] ?? {}, words) ?? ''),
})

/** `fields` but those a form draws on its own, before the rest. */
const fieldsBut = (fields: Fields, own: readonly string[]): Fields =>
  Object.fromEntries(Object.entries(fields).filter(([field]) => !own.includes(field)))

/** What a schema form gives, as a setting holds it: null for what is no JSON. */
function jsonOrNull(value: unknown): JsonValue | null {
  const parsed = JsonValue.safeParse(value)
  return parsed.success ? parsed.data : null
}

/**
 * A schema form's change, as `put` takes a setting: stable, so a scrub of one setting redraws its
 * row and not every other one.
 */
export function useSettingChange(
  put: (field: string, value: JsonValue | null) => void,
): (field: string, value: unknown) => void {
  const latest = useLatest(put)
  return useCallback(
    (field: string, value: unknown) => latest.current(field, jsonOrNull(value)),
    [latest],
  )
}
