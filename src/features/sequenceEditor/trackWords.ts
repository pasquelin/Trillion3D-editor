import type { TFunction } from 'i18next'
import { engineSchema, type EngineSchema } from '@/engine/engineSchema'
import { moduleOn, type ProjectModules } from '@/engine/projectModules'
import {
  fieldChoice,
  fieldHint,
  fieldLabel,
  fieldWords,
  postWords,
  type FieldWords,
} from '@/features/settings/fieldWords'
import type { ActorKind } from '@/model/level'
import {
  appliesTo,
  moduleOfTrack,
  OWN_PROPERTIES,
  trackFacts,
  trackKey,
  type FieldTarget,
  type TrackKind,
} from '@/model/sequence'
import { fieldKind, type KeyableField } from './keyableFields'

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
} satisfies Record<Exclude<FieldTarget, 'post'>, FieldWords>

/**
 * Where `target`'s `field` finds its words: a camera's look's under its world family, as Details
 * words them (`postWords`), read in `schema`; any other's under its class (`WORDS`).
 */
export const keyedWords = (
  target: FieldTarget,
  field: string,
  schema: EngineSchema | null = engineSchema(),
): FieldWords =>
  target === 'post' ? postWords(schema?.cameraPostProcess[field]?.family) : WORDS[target]

/** The camera's field that says how much of its look the view takes: listed with that look, as
 *  Details draws it at the head of the look's fields. */
const LOOK_WEIGHT = 'postProcessBlendWeight'

/** What « + Track » lists `field` under: what holds it, the camera's look taking its weight. */
const groupOf = ({ target, field }: KeyableField): FieldTarget =>
  target === 'camera' && field === LOOK_WEIGHT ? 'post' : target

/** What a track is called, and what it drives, in the reader's language. */
export function trackWords(t: TFunction, kind: TrackKind): { label: string; hint: string } {
  if (kind.property !== 'field')
    return {
      label: t(`sequenceEditor.property.${kind.property}`),
      hint: t(`sequenceEditor.propertyHint.${kind.property}`),
    }
  const words = keyedWords(kind.target, kind.field)
  const label = fieldLabel(t, kind.field, words)
  return {
    label,
    hint: fieldHint(t, kind.field, {}, words) ?? t('sequenceEditor.fieldHint', { name: label }),
  }
}

/**
 * What a channel `name` of a track of `kind` is called and what it holds, as the key's form and the
 * Curve Editor's lanes name it.
 */
export function channelWords(
  t: TFunction,
  kind: TrackKind,
  name: string,
): { label: string; hint: string } {
  const field = kind.property === 'field' ? trackWords(t, kind) : null
  const single = trackFacts(kind).channels.length === 1
  // A field's one value bears the field's name; a colour's channels and a property's their own,
  // a scale per channel saying what its field does — its channels are no share from 0 to 1.
  const scale = kind.property === 'field' && kind.type === 'linearColor'
  const label = field && single ? field.label : t(`sequenceEditor.channel.${name}`)
  const hint = field && (single || scale) ? field.hint : t(`sequenceEditor.channelHint.${name}`)
  return { label, hint }
}

/** An option of an enum track, by the word Details shows it with (`fieldChoice`). */
export function optionWord(t: TFunction, kind: TrackKind, option: string): string {
  return kind.property === 'field'
    ? fieldChoice(t, kind.field, option, keyedWords(kind.target, kind.field))
    : option
}

/** What « + Track » asks `levelSequence.addTrack` for: a property, or a field. */
type TrackAsk = { property: string } | { target: FieldTarget; field: string }

/** One row of « + Track »: what it adds, its words, its group's, and why it is taken. */
type TrackChoice = {
  key: string
  label: string
  hint: string
  group: string
  taken?: string
  ask: TrackAsk
}

/**
 * « + Track » of a bound actor of `kind`, as the reference Sequence editor lists it: the actor's own
 * tracks (its transform, its visibility, a model's animation, a spawnable's Spawned track…), then
 * every engine setting it can key (`keyableFields`), grouped by what holds it — its node, its
 * material, its light, its camera, its camera's look with its weight —, each named as Details
 * names it. A track `held` already (by `trackKey`, `animation` for the Skeletal Animation track)
 * stays listed, greyed, saying so. None of a module the project switched off (`modules`,
 * `moduleOfTrack`): an effect's spawning while the particles are, a camera's aperture or focus
 * while the effects are.
 */
export function trackChoices(
  t: TFunction,
  kind: ActorKind,
  fields: readonly KeyableField[],
  held: ReadonlySet<string>,
  spawnable = false,
  modules?: ProjectModules,
): TrackChoice[] {
  const actor = t('sequenceEditor.targets.actor')
  const own: TrackChoice[] = OWN_PROPERTIES.filter(
    property =>
      appliesTo({ property }, kind, spawnable) && moduleOn(modules, moduleOfTrack(property)),
  ).map(property => ({
    key: property,
    ...trackWords(t, { property }),
    group: actor,
    ask: { property },
  }))
  // The Skeletal Animation track: a model's clips, laid as blocks.
  if (kind === 'model')
    own.push({
      key: 'animation',
      label: t('sequenceEditor.property.animation'),
      hint: t('sequenceEditor.propertyHint.animation'),
      group: actor,
      ask: { property: 'animation' },
    })
  const engine = fields
    .filter(({ target, field }) => moduleOn(modules, moduleOfTrack({ target, field })))
    .map((field): TrackChoice => {
      const track = fieldKind(field)
      return {
        key: trackKey(track),
        ...trackWords(t, track),
        group: t(`sequenceEditor.targets.${groupOf(field)}`),
        ask: { target: field.target, field: field.field },
      }
    })
  const taken = t('sequenceEditor.trackTaken')
  return [...own, ...engine].map(choice => (held.has(choice.key) ? { ...choice, taken } : choice))
}
