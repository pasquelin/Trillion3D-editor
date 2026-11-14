import { mdiRhombus, mdiRhombusOutline, mdiRhombusSplit } from '@mdi/js'
import { useContext, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { Us } from '@shared/domain/time'
import { ToolButton } from '@/components/ToolButton'
import { act } from '@/core/actions/registry'
import { inOwnGesture } from '@/core/gesture'
import type { EngineSchema } from '@/engine/engineSchema'
import { cachedOn } from '@/engines/core/cachedOn'
import { DetailsTargetsContext } from '@/features/details/detailsTargets'
import { useFrontPath } from '@/features/shell/documents'
import { TIP_LEFT } from '@/helpers/tooltip'
import { useEngineSchema } from '@/hooks/useEngineSchema'
import { actorsById } from '@/model/hierarchy'
import type { Actor } from '@/model/level'
import type { FieldTarget, Sequence, SequenceTrack } from '@/model/sequence'
import { channelsOf, documentValue } from '@/runtime/sequenceValues'
import { useLevelStore } from '@/stores/level'
import { useSequencerView } from '@/stores/sequencer'
import { keyableFields, type KeyableField } from '../keyableFields'
import { bindingCarrying, carriedIn, shownObject } from '../pickedSpawn'
import { sequenceDocuments } from '../sequenceDocuments'
import { actedScene, editsActedScene } from '../workingScene'

/** What a setting is to the sequence in front: not animated, animated, keyed at the head. */
type KeyState = 'none' | 'animated' | 'keyed'

const ICONS: Record<KeyState, string> = {
  none: mdiRhombusOutline,
  animated: mdiRhombusSplit,
  keyed: mdiRhombus,
}

/** The keyable fields of each actor as Details holds it, by `target.field`: listed once per actor
 *  object, whichever of its rows asks first. */
const keyables = new WeakMap<Actor, ReadonlyMap<string, KeyableField>>()

const keyableOf = (schema: EngineSchema, sequence: Sequence, actor: Actor) =>
  cachedOn(keyables, actor, () => {
    const fields = keyableFields(schema, actor, shownObject(sequence, actor.id))
    return new Map(fields.map(field => [`${field.target}.${field.field}`, field]))
  })

/**
 * The track of `target.field` of the actor Details edits, in `sequence`: the binding of the actor
 * it carries (`spawned`), or of the scene's actor of that id; null where none is.
 */
function fieldTrackOf(
  sequence: Sequence | null,
  actor: Actor | null,
  spawned: boolean,
  target: FieldTarget,
  field: string,
): SequenceTrack | null {
  if (!sequence || !actor) return null
  const binding = spawned
    ? bindingCarrying(sequence, actor.id)
    : sequence.bindings.find(one => one.actorId === actor.id && !one.spawn)
  const track = binding?.tracks.find(
    one => one.property === 'field' && one.target === target && one.field === field,
  )
  return track ?? null
}

/** `track` at the head `time`: keyed there, keyed elsewhere, or keying nothing. */
function keyStateAt(track: SequenceTrack | null, time: Us): KeyState {
  if (!track?.channels.some(channel => channel.keys.length > 0)) return 'none'
  return track.channels.some(channel => channel.keys.some(key => key.time === time))
    ? 'keyed'
    : 'animated'
}

/**
 * The key at the end of a Details row of an engine setting while a sequence's tab is in front —
 * the reference editor's key beside each animatable property: it shows whether the sequence
 * animates the setting of the actor Details edits, and whether a key stands at the head; a click
 * keys it there with the value the row shows (`levelSequence.addKey`), its track made and the actor
 * bound where they are missing. Drawn for an actor in the world the tab shows — one of the scene
 * it acts on, or one it carries (`DetailsTargets.spawn`) — and a setting a track keys; nothing
 * otherwise. Every row of every target goes by it: `DescriptorSection`'s and `SchemaForm`'s
 * `actionFor` (`fieldKeys`).
 */
export function FieldKeyButton({ target, field }: { target: FieldTarget; field: string }) {
  const { t } = useTranslation()
  const targets = useContext(DetailsTargetsContext)
  const path = useFrontPath('levelSequence')
  const schema = useEngineSchema()
  const actor = targets?.actors.at(-1) ?? null
  const spawned = targets?.spawn !== undefined
  const sequence = sequenceDocuments.useEntries(state =>
    path ? (state.entries[path]?.value ?? null) : null,
  )
  const levelId = sequence?.levelId ?? null
  // One its tab shows: an actor of the scene it acts on, none it carries answering to its id.
  const inScene = useLevelStore(state => {
    const scene = editsActedScene(levelId, state) ? actedScene(levelId, state) : null
    return scene !== null && actor !== null && actorsById(scene.level).has(actor.id)
  })
  const track = fieldTrackOf(sequence, actor, spawned, target, field)
  // The answer, not the head: playing, only a key reached or left draws the button again.
  const state = useSequencerView(path ?? '', view => keyStateAt(track, view.playhead))
  if (!path || !sequence || !schema || !targets || !actor) return null
  const carried = carriedIn(sequence, actor.id)
  const reached = spawned ? carried !== null : inScene && carried === null
  const keyable = reached ? keyableOf(schema, sequence, actor).get(`${target}.${field}`) : undefined
  if (!keyable) return null

  const key = () =>
    // Several actors edited together, each keyed with its own value: one undo step.
    inOwnGesture(() => {
      for (const one of targets.actors) {
        const shown = channelsOf(documentValue(one, target, field), keyable.type, keyable.options)
        // A setting the actor leaves to the engine: what the view shows of it, as « Add key ».
        const values = shown.every(value => value !== undefined) ? { values: shown } : {}
        act('levelSequence.addKey', {
          path,
          actorIds: [one.id],
          property: { target, field },
          ...values,
          // The panel stays as it is under the pointer: no key form opening above the row.
          keepPicks: true,
        })
      }
    })

  return (
    <ToolButton
      icon={ICONS[state]}
      label={t(`sequencer.fieldKey.${state}`)}
      description={t(`sequencer.fieldKey.${state}Hint`)}
      tooltip={TIP_LEFT}
      variant="header"
      active={state === 'keyed'}
      onClick={key}
    />
  )
}

/** The studio's rows that write an engine setting under another name, by that setting's name. */
const STUDIO_NAMES: Partial<Record<FieldTarget, Readonly<Record<string, string>>>> = {
  light: { angle: 'outerConeAngle', innerAngle: 'innerConeAngle' },
  camera: { aspectRatio: 'aspect' },
}

const keysOf =
  (target: FieldTarget) =>
  (name: string): ReactNode => (
    <FieldKeyButton target={target} field={STUDIO_NAMES[target]?.[name] ?? name} />
  )

/**
 * The key buttons of the rows of each target's settings, by row name (`actionFor`): one function
 * each, the same at every render, so a memoised form draws a row again only when it changes.
 */
export const fieldKeys: Readonly<Record<FieldTarget, (name: string) => ReactNode>> = {
  object: keysOf('object'),
  material: keysOf('material'),
  light: keysOf('light'),
  camera: keysOf('camera'),
}
