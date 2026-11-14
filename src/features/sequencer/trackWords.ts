import type { TFunction } from 'i18next'
import { fieldHint, fieldLabel, fieldWords, type FieldWords } from '@/features/settings/fieldWords'
import type { FieldTarget, TrackKind } from '@/model/sequence'

/**
 * Where a field track's field finds its words: its class's in `engineFields` (`objects.<class>`),
 * a camera's — which no class of the schema's `objects` lists, its fields being the engine's
 * `Camera` type's (`objectDefaults.fields`) — beside them, under `objects.camera`.
 */
const WORDS = {
  object: fieldWords('objects.object'),
  material: fieldWords('objects.material'),
  light: fieldWords('objects.light'),
  camera: fieldWords('objects.camera'),
} satisfies Record<FieldTarget, FieldWords>

/** What a track is called, and what it drives, in the reader's language. */
export function trackWords(t: TFunction, kind: TrackKind): { label: string; hint: string } {
  if (kind.property !== 'field')
    return {
      label: t(`sequencer.property.${kind.property}`),
      hint: t(`sequencer.propertyHint.${kind.property}`),
    }
  const words = WORDS[kind.target]
  const label = fieldLabel(t, kind.field, words)
  return {
    label,
    hint: fieldHint(t, kind.field, {}, words) ?? t('sequencer.fieldHint', { name: label }),
  }
}
