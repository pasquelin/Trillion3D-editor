import { useTranslation } from 'react-i18next'
import { NumberField } from '@/components/NumberField'
import { UNCHOSEN } from '@/components/panelStyles'
import { PropertySection } from '@/components/PropertySection'
import { SelectField } from '@/components/SelectField'
import { SliderField } from '@/components/SliderField'
import { ToggleField } from '@/components/ToggleField'
import { act } from '@/core/actions/registry'
import { ChoiceRow } from '@/components/rows'
import { takenNumber, type EngineSchema } from '@/engine/engineSchema'
import { boundedFields } from '@/features/details/engineFieldBounds'
import { needSentence, type Need } from '@/features/details/fieldNeeds'
import { ROW_RULES } from '@/features/settings/SchemaForm'
import { controlOf, fromShown, shownField } from '@/features/settings/schemaControl'
import { rowState } from '@/components/fieldDisabled'
import { HINT_LEFT } from '@/helpers/tooltip'
import { useEngineSchema } from '@/hooks/useEngineSchema'
import {
  INTERPOLATIONS,
  TANGENT_MODES,
  trackFacts,
  WEIGHT_MODES,
  type HandleSide,
  type Interpolation,
  type Sequence,
  type SequenceTrack,
  type TangentMode,
  type WeightMode,
} from '@/model/sequence'
import { trackById, type KeyAt } from '@/model/sequenceEdits'
import { sideHandle } from '@/runtime/sequenceCurve'
import { isOn } from '@/runtime/sequenceSpawned'
import { usToSeconds } from '@shared/domain/time'
import { EDIT_GESTURE } from '@/core/gesture'
import { channelSchema } from '../../../keyableFields'
import { channelWords, optionWord } from '../../../trackWords'
import { keyWaits, type KeyWait } from './sequenceFieldUses'

/** What to do first, for a row of a key that waits (`keyWaits`). */
const KEY_NEEDS: Record<KeyWait, Need> = {
  cubicHere: {
    turn: 'set',
    names: [{ key: 'sequenceEditor.interpolation' }],
    to: 'sequenceEditor.interpolations.cubic',
  },
  autoSlope: {
    turn: 'away',
    names: [{ key: 'sequenceEditor.tangents' }],
    from: 'sequenceEditor.tangentModes.auto',
  },
  previousKey: { own: 'sequenceEditor.needs.previousKey' },
  cubicBefore: { own: 'sequenceEditor.needs.cubicBefore' },
  nextKey: { own: 'sequenceEditor.needs.nextKey' },
}

/** The same wait for a smart auto key, which names its own mode. */
const SMART_SLOPE: Need = {
  turn: 'away',
  names: [{ key: 'sequenceEditor.tangents' }],
  from: 'sequenceEditor.tangentModes.smartAuto',
}

/** How a number of a key is drawn: on a slider between two ends, or typed, an end or both open. */
type NumberControl =
  | { kind: 'slider'; min: number; max: number; step: number }
  | { kind: 'number'; min?: number; max?: number; step?: number }

/** A colour picked, keyed in sRGB from 0 to 1 and held to it where the engine writes it, converted
 *  to linear light there (`heldColour`, `sequenceSpec.ts`): the type's own range, whatever field. */
const COLOR_CHANNEL: NumberControl = { kind: 'slider', min: 0, max: 1, step: 0.01 }

const TYPED: NumberControl = { kind: 'number' }

/** A number of a key as its row shows it, and the key's value back from what is typed there. */
type ShownNumber = { control: NumberControl; shown: number; keyed: (shown: number) => number }

/**
 * How a number of `track` at `value` is drawn: its ends and notch the engine's table's
 * (`channelSchema`, `controlOf`) — a scale per channel's by each of its numbers —, an angle the
 * engine counts in radians shown in degrees (`shownField`), as its label says; a colour picked's
 * channels by the type's range; typed where nothing gives one. What is typed or slid keys the
 * nearest value the field takes (`takenNumber`): an open end, a step inside.
 */
function shownNumber(
  schema: EngineSchema | null,
  track: SequenceTrack,
  value: number,
): ShownNumber {
  const typed: ShownNumber = { control: TYPED, shown: value, keyed: shown => shown }
  if (track.property !== 'field') return typed
  if (track.type === 'color') return { ...typed, control: COLOR_CHANNEL }
  const one = channelSchema(schema, track)
  if (!one) return typed
  // Drawn from the schema `channelSchema` reads — the engine's table of object defaults, or of a
  // camera's post-process —, with the range and step the editor knows of the field (a sun's
  // radius by hundredths of a degree); that schema takes what is keyed.
  const drawn = boundedFields(`objects.${track.target}`, { [track.field]: one })[track.field] ?? one
  const seen = shownField(drawn, value)
  const shown = typeof seen.value === 'number' ? seen.value : value
  const control = controlOf(seen.schema, shown, ROW_RULES)
  return {
    control: control.kind === 'slider' || control.kind === 'number' ? control : TYPED,
    shown,
    keyed: next => {
      const back = fromShown(drawn, next)
      return takenNumber(one, typeof back === 'number' ? back : next)
    },
  }
}

/** One channel's value at the key, by the control its field asks: an option of its list, a box to
 *  tick, a number on a slider or typed. */
function KeyValueField({
  track,
  name,
  value,
  onChange,
}: {
  track: SequenceTrack
  name: string
  value: number
  onChange: (value: number) => void
}) {
  const { t } = useTranslation()
  const schema = useEngineSchema()
  const { label, hint } = channelWords(t, track, name)
  const shared = { label, hint: HINT_LEFT(hint), scId: `sequenceEditor.value.${name}` }
  if (track.property === 'field' && track.options) {
    // A key holds an option by its rank in the track's list (`sequenceSpec.ts`).
    const options = track.options.map((option, rank) => ({
      value: String(rank),
      label: optionWord(t, track, option),
    }))
    const rank = String(Math.round(value))
    return (
      <SelectField<string>
        {...shared}
        value={options.some(option => option.value === rank) ? rank : null}
        unnamedLabel={UNCHOSEN}
        options={options}
        onChange={next => onChange(Number(next))}
      />
    )
  }
  if (trackFacts(track).holds)
    return <ToggleField {...shared} value={isOn(value)} onChange={on => onChange(on ? 1 : 0)} />
  const { control, shown, keyed } = shownNumber(schema, track, value)
  const change = (next: number) => onChange(keyed(next))
  if (control.kind === 'slider') {
    const { kind: _slider, ...range } = control
    return <SliderField {...EDIT_GESTURE} {...shared} {...range} value={shown} onChange={change} />
  }
  const { kind: _typed, ...range } = control
  return <NumberField {...EDIT_GESTURE} {...shared} {...range} value={shown} onChange={change} />
}

/**
 * The picked key's properties — the key menu: its transition, its slopes, and the value of each
 * channel at that instant; a row that changes nothing yet is greyed with what to do first
 * (`keyWaits`). Shown for the first key picked; a change of transition or slope mode goes to all
 * of them.
 */
export function SequenceSettingsKey({
  path,
  sequence,
  keys,
}: {
  path: string
  sequence: Sequence
  keys: readonly KeyAt[]
}) {
  const { t } = useTranslation()
  const first = keys[0]
  const found = first ? trackById(sequence, first.trackId) : null
  if (!first || !found) return null
  const { track } = found
  const facts = trackFacts(track)
  const names = facts.channels
  const atKey = track.channels.map(channel => channel.keys.find(key => key.time === first.time))
  const shown = atKey.find(key => key !== undefined)
  // The channel the key shown stands on: what its weights are written to.
  const shownChannel = atKey.findIndex(key => key !== undefined)
  if (!shown) return null
  const holds = facts.holds === true
  const ref = [{ trackId: first.trackId, time: usToSeconds(first.time) }]
  const edit = (change: Record<string, unknown>, only?: boolean) =>
    act('levelSequence.editKeys', { path, ...(only ? { keys: ref } : {}), ...change })
  const weighted = shown.weightMode ?? 'none'
  const others = keys.slice(1).flatMap(key => {
    const at = trackById(sequence, key.trackId)
    return at ? [{ track: at.track, time: key.time }] : []
  })
  const waits = keyWaits([{ track, time: first.time }, ...others])
  const waiting = (row: keyof typeof waits) => {
    const wait = waits[row]
    if (!wait) return undefined
    const smart = wait === 'autoSlope' && shown.tangentMode === 'smartAuto'
    return needSentence(t, smart ? SMART_SLOPE : KEY_NEEDS[wait], null)
  }
  // A slope is edited on one curve: a track of several channels has them in the curve editor.
  const slopes = names.length === 1
  const twoSlopes = shown.tangentMode === 'break'

  /** The length of a handle, for a side the weight mode counts. */
  const weightField = (side: HandleSide) => {
    if (!slopes || holds || (weighted !== side && weighted !== 'both')) return null
    const arrives = side === 'arrive'
    // A side with no length of its own has the engine's: a third of the segment's line.
    const along = track.channels[shownChannel]?.keys ?? []
    const index = along.findIndex(key => key.time === first.time)
    const standard =
      sideHandle(along, index, side, arrives ? shown.arrive : shown.leave, shown) ?? 0
    const row = arrives
      ? { label: 'sequenceEditor.arriveWeight', hint: 'sequenceEditor.arriveWeightHint' }
      : { label: 'sequenceEditor.leaveWeight', hint: 'sequenceEditor.leaveWeightHint' }
    return (
      <NumberField
        {...EDIT_GESTURE}
        label={t(row.label)}
        {...rowState(t(row.hint), waiting('slope'))}
        scId={row.label}
        value={(arrives ? shown.arriveWeight : shown.leaveWeight) ?? standard}
        min={0.01}
        step={0.01}
        onChange={weight =>
          edit(
            arrives
              ? { arriveWeight: weight, channel: shownChannel }
              : { leaveWeight: weight, channel: shownChannel },
            true,
          )
        }
      />
    )
  }

  return (
    <PropertySection title={t('sequenceEditor.key')} scId="sequenceEditor.key">
      {!holds && (
        <>
          <ChoiceRow<Interpolation>
            explained
            label={t('sequenceEditor.interpolation')}
            hint={t('sequenceEditor.interpolationHint')}
            blocked={waiting('interpolation')}
            scId="sequenceEditor.interpolation"
            value={shown.interpolation}
            options={INTERPOLATIONS}
            prefix="sequenceEditor.interpolations."
            onChange={interpolation => edit({ interpolation })}
          />
          <ChoiceRow<TangentMode>
            explained
            label={t('sequenceEditor.tangents')}
            hint={t('sequenceEditor.tangentsHint')}
            blocked={waiting('tangents')}
            scId="sequenceEditor.tangents"
            value={shown.tangentMode}
            options={TANGENT_MODES}
            prefix="sequenceEditor.tangentModes."
            onChange={tangentMode => edit({ tangentMode })}
          />
          <ChoiceRow<WeightMode>
            explained
            label={t('sequenceEditor.weightMode')}
            hint={t('sequenceEditor.weightModeHint')}
            // Greyed only when none of the keys picked uses weights: the engine ignores those of a
            // key whose slopes it works out itself, and of a linear one.
            blocked={waiting('weights')}
            scId="sequenceEditor.weightMode"
            value={weighted}
            options={WEIGHT_MODES}
            prefix="sequenceEditor.weightModes."
            onChange={weightMode => edit({ weightMode })}
          />
        </>
      )}
      {names.map((name, channel) => {
        const key = atKey[channel]
        return key ? (
          <KeyValueField
            key={name}
            track={track}
            name={name}
            value={key.value}
            onChange={value => edit({ value, channel }, true)}
          />
        ) : null
      })}
      {/* An auto or manual key has one slope (`editKeys`): the auto one is the editor's, shown. */}
      {slopes && !holds && !twoSlopes && (
        <NumberField
          {...EDIT_GESTURE}
          label={t('sequenceEditor.slope')}
          {...rowState(t('sequenceEditor.slopeHint'), waiting('slope'))}
          scId="sequenceEditor.arrive"
          value={shown.arrive}
          onChange={arrive => edit({ arrive, channel: 0 }, true)}
        />
      )}
      {weightField('arrive')}
      {weightField('leave')}
      {slopes && !holds && twoSlopes && (
        <>
          <NumberField
            {...EDIT_GESTURE}
            label={t('sequenceEditor.arrive')}
            {...rowState(t('sequenceEditor.arriveHint'), waiting('arrive'))}
            scId="sequenceEditor.arrive"
            value={shown.arrive}
            onChange={arrive => edit({ arrive, channel: 0 }, true)}
          />
          <NumberField
            {...EDIT_GESTURE}
            label={t('sequenceEditor.leave')}
            {...rowState(t('sequenceEditor.leaveHint'), waiting('leave'))}
            scId="sequenceEditor.leave"
            value={shown.leave}
            onChange={leave => edit({ leave, channel: 0 }, true)}
          />
        </>
      )}
    </PropertySection>
  )
}
