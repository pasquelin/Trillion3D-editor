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
import {
  appliesTo,
  isRigSetting,
  OWN_PROPERTIES,
  trackKey,
  trackName,
  type FieldTarget,
  type OwnProperty,
  type Sequence,
  type SequenceChannel,
  type SequenceTrack,
  type TrackKind,
} from '@/model/sequence'
import { currentValues } from '@/runtime/sequenceValues'
import { useLevelStore } from '@/stores/level'
import { useSequencerView } from '@/stores/sequencer'
import { fieldKind, keyableFields, type KeyableField } from '../keyableFields'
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
 * What a Details row's key keys: an engine setting of the actor, or one of its own tracks — a
 * rig's setting, or `channels` of its transform (a Transform row's three) —, by its `trackKey`.
 */
type KeyedSetting =
  { target: FieldTarget; field: string } | { property: OwnProperty; channels?: readonly number[] }

const keyOfSetting = (setting: KeyedSetting): string =>
  'property' in setting ? setting.property : `${setting.target}.${setting.field}`

/**
 * The track named `key` (`trackKey`) of the actor Details edits, in `sequence`: the binding of the
 * actor it carries (`spawned`), or of the scene's actor of that id; null where none is.
 */
function trackOf(
  sequence: Sequence | null,
  actor: Actor | null,
  spawned: boolean,
  key: string,
): SequenceTrack | null {
  if (!sequence || !actor) return null
  const binding = spawned
    ? bindingCarrying(sequence, actor.id)
    : sequence.bindings.find(one => one.actorId === actor.id && !one.spawn)
  return binding?.tracks.find(one => trackKey(one) === key) ?? null
}

/** `track` at the head `time`, read on its `channels` alone where given: keyed there, keyed
 *  elsewhere, or keying nothing. */
function keyStateAt(
  track: SequenceTrack | null,
  time: Us,
  channels: readonly number[] | undefined,
): KeyState {
  const any = (test: (channel: SequenceChannel) => boolean) =>
    track?.channels.some((channel, at) => (!channels || channels.includes(at)) && test(channel)) ??
    false
  if (!any(channel => channel.keys.length > 0)) return 'none'
  return any(channel => channel.keys.some(key => key.time === time)) ? 'keyed' : 'animated'
}

/** The track `setting` keys on `actor`, as « + Track » would make it; null where it keys none. */
function kindOf(
  setting: KeyedSetting,
  schema: EngineSchema | null,
  sequence: Sequence,
  actor: Actor,
  spawned: boolean,
): TrackKind | null {
  if ('property' in setting) {
    const kind = { property: setting.property }
    return appliesTo(kind, actor.kind, spawned) ? kind : null
  }
  const keyable = schema && keyableOf(schema, sequence, actor).get(keyOfSetting(setting))
  return keyable ? fieldKind(keyable) : null
}

/**
 * The key at the end of a Details row while a sequence's tab is in front — the reference editor's
 * key beside each animatable property: it shows whether the sequence animates the setting of the
 * actor Details edits, and whether a key stands at the head; a click keys it there with the value
 * the row shows (`levelSequence.addKey`), its track made and the actor bound where they are
 * missing. Drawn for an actor in the world the tab shows — one of the scene it acts on, or one it
 * carries (`DetailsTargets.spawn`) — and a setting a track keys; nothing otherwise. An engine
 * setting's rows go by it through `fieldKeys`, a rig's own settings through `ownKeys`, the place
 * and the turn of the Transform rows through `transformKeys`.
 */
function KeyButton({ setting }: { setting: KeyedSetting }) {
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
  const channels = 'property' in setting ? setting.channels : undefined
  const track = trackOf(sequence, actor, spawned, keyOfSetting(setting))
  // The answer, not the head: playing, only a key reached or left draws the button again.
  const state = useSequencerView(path ?? '', view => keyStateAt(track, view.playhead, channels))
  if (!path || !sequence || !targets || !actor) return null
  const carried = carriedIn(sequence, actor.id)
  const reached = spawned ? carried !== null : inScene && carried === null
  const kind = reached ? kindOf(setting, schema, sequence, actor, spawned) : null
  if (!kind) return null

  const key = () => {
    // The scene's actors as they stand now: Details holds them with their poses aside.
    const level = useLevelStore.getState().level
    const byId = level && !spawned ? actorsById(level) : null
    // Several actors edited together, each keyed with its own value: one undo step.
    inOwnGesture(() => {
      for (const one of targets.actors) {
        const shown = currentValues(kind, byId?.get(one.id) ?? one, null)
        // A Transform row keys its own three channels, the others left as they are.
        const values = channels
          ? shown.map((value, at) => (channels.includes(at) ? value : null))
          : shown
        // A setting the actor leaves to the engine: what the view shows of it, as « Add key ».
        const given = values.every(value => value !== undefined) ? { values } : {}
        act('levelSequence.addKey', {
          path,
          actorIds: [one.id],
          property: trackName(kind),
          ...given,
          // The panel stays as it is under the pointer: no key form opening above the row.
          keepPicks: true,
        })
      }
    })
  }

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
    <KeyButton setting={{ target, field: STUDIO_NAMES[target]?.[name] ?? name }} />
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
  post: keysOf('post'),
}

/**
 * The key buttons of the rows of an actor's own settings a track of the same name keys — a rail's
 * mount position, a crane's arm (`isRigSetting`) —, by row name (`actionFor`); none for another row.
 */
export const ownKeys = (name: string): ReactNode => {
  const property = OWN_PROPERTIES.find(one => one === name)
  return property && isRigSetting(property) ? <KeyButton setting={{ property }} /> : null
}

/** The keys of the Transform rows of a place and a turn: each its three channels of the transform
 *  track. A scale's row holds its link already, and a line ends with two buttons at most. */
export const transformKeys: Readonly<Record<'position' | 'rotation', ReactNode>> = {
  position: <KeyButton setting={{ property: 'transform', channels: [0, 1, 2] }} />,
  rotation: <KeyButton setting={{ property: 'transform', channels: [3, 4, 5] }} />,
}
