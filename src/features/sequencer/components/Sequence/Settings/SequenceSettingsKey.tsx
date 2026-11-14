import type { TFunction } from 'i18next'
import { useTranslation } from 'react-i18next'
import { NumberField } from '@/components/NumberField'
import { UNCHOSEN } from '@/components/panelStyles'
import { PropertySection } from '@/components/PropertySection'
import { SelectField } from '@/components/SelectField'
import { SliderField } from '@/components/SliderField'
import { ToggleField } from '@/components/ToggleField'
import { act } from '@/core/actions/registry'
import { ChoiceRow } from '@/components/rows'
import type { EngineSchema } from '@/engine/engineSchema'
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
import { usToSeconds } from '@shared/domain/time'
import { EDIT_GESTURE } from '@/core/gesture'
import { keyedSchema } from '../../../keyableFields'
import { optionWord, trackWords } from '../../../trackWords'
import { keyWaits, type KeyWait } from './sequenceFieldUses'

/** What to do first, for a row of a key that waits (`keyWaits`). */
const KEY_NEEDS: Record<KeyWait, Need> = {
  cubicHere: {
    turn: 'set',
    names: [{ key: 'sequencer.interpolation' }],
    to: 'sequencer.interpolations.cubic',
  },
  autoSlope: {
    turn: 'away',
    names: [{ key: 'sequencer.tangents' }],
    from: 'sequencer.tangentModes.auto',
  },
  previousKey: { own: 'sequencer.needs.previousKey' },
  cubicBefore: { own: 'sequencer.needs.cubicBefore' },
  nextKey: { own: 'sequencer.needs.nextKey' },
}

/** The same wait for a smart auto key, which names its own mode. */
const SMART_SLOPE: Need = {
  turn: 'away',
  names: [{ key: 'sequencer.tangents' }],
  from: 'sequencer.tangentModes.smartAuto',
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
 * How a number of `track` at `value` is drawn, as Details draws its field: its ends and notch the
 * engine's table's (`keyedSchema`, `controlOf`) — a scale per channel's by each of its numbers —,
 * an angle the engine counts in radians shown in degrees (`shownField`), as its label says; a
 * colour picked's channels by the type's range; typed where nothing gives one.
 */
function shownNumber(
  schema: EngineSchema | null,
  track: SequenceTrack,
  value: number,
): ShownNumber {
  const typed: ShownNumber = { control: TYPED, shown: value, keyed: shown => shown }
  if (track.property !== 'field') return typed
  if (track.type === 'color') return { ...typed, control: COLOR_CHANNEL }
  const field = schema ? keyedSchema(schema, track.target, track.field) : undefined
  const one = track.type === 'linearColor' ? field?.items : field
  if (!one) return typed
  const seen = shownField(one, value)
  const shown = typeof seen.value === 'number' ? seen.value : value
  const control = controlOf(seen.schema, shown, ROW_RULES)
  return {
    control: control.kind === 'slider' || control.kind === 'number' ? control : TYPED,
    shown,
    keyed: next => {
      const back = fromShown(one, next)
      return typeof back === 'number' ? back : next
    },
  }
}

/** What a channel of `track` is called and what it holds. */
function channelOf(t: TFunction, track: SequenceTrack, name: string) {
  const field = track.property === 'field' ? trackWords(t, track) : null
  const single = trackFacts(track).channels.length === 1
  // A field's one value bears the field's name; a colour's channels and a property's their own,
  // a scale per channel saying what its field does — its channels are no share from 0 to 1.
  const scale = track.property === 'field' && track.type === 'linearColor'
  const label = field && single ? field.label : t(`sequencer.channel.${name}`)
  const hint = field && (single || scale) ? field.hint : t(`sequencer.channelHint.${name}`)
  return { label, hint }
}

/** From where a held channel reads as on (a bool track reads a key at 0.5 or more as on). */
const HELD_ON = 0.5

/** One channel's value at the key, by the control its field asks: an option of its list, a box to
 *  tick, a number on a slider or typed. */
function KeyValueField({
  track,
  name,
  value,
  holds,
  onChange,
}: {
  track: SequenceTrack
  name: string
  value: number
  holds: boolean
  onChange: (value: number) => void
}) {
  const { t } = useTranslation()
  const schema = useEngineSchema()
  const { label, hint } = channelOf(t, track, name)
  const shared = { label, hint: HINT_LEFT(hint), scId: `sequencer.value.${name}` }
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
  if (holds)
    return (
      <ToggleField {...shared} value={value >= HELD_ON} onChange={on => onChange(on ? 1 : 0)} />
    )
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
  const names = trackFacts(track).channels
  const atKey = track.channels.map(channel => channel.keys.find(key => key.time === first.time))
  const shown = atKey.find(key => key !== undefined)
  // The channel the key shown stands on: what its weights are written to.
  const shownChannel = atKey.findIndex(key => key !== undefined)
  if (!shown) return null
  const holds = trackFacts(track).holds === true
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
      ? { label: 'sequencer.arriveWeight', hint: 'sequencer.arriveWeightHint' }
      : { label: 'sequencer.leaveWeight', hint: 'sequencer.leaveWeightHint' }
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
    <PropertySection title={t('sequencer.key')} scId="sequencer.key">
      {!holds && (
        <>
          <ChoiceRow<Interpolation>
            explained
            label={t('sequencer.interpolation')}
            hint={t('sequencer.interpolationHint')}
            blocked={waiting('interpolation')}
            scId="sequencer.interpolation"
            value={shown.interpolation}
            options={INTERPOLATIONS}
            prefix="sequencer.interpolations."
            onChange={interpolation => edit({ interpolation })}
          />
          <ChoiceRow<TangentMode>
            explained
            label={t('sequencer.tangents')}
            hint={t('sequencer.tangentsHint')}
            blocked={waiting('tangents')}
            scId="sequencer.tangents"
            value={shown.tangentMode}
            options={TANGENT_MODES}
            prefix="sequencer.tangentModes."
            onChange={tangentMode => edit({ tangentMode })}
          />
          <ChoiceRow<WeightMode>
            explained
            label={t('sequencer.weightMode')}
            hint={t('sequencer.weightModeHint')}
            // Greyed only when none of the keys picked uses weights: the engine ignores those of a
            // key whose slopes it works out itself, and of a linear one.
            blocked={waiting('weights')}
            scId="sequencer.weightMode"
            value={weighted}
            options={WEIGHT_MODES}
            prefix="sequencer.weightModes."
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
            holds={holds}
            onChange={value => edit({ value, channel }, true)}
          />
        ) : null
      })}
      {/* An auto or manual key has one slope (`editKeys`): the auto one is the editor's, shown. */}
      {slopes && !holds && !twoSlopes && (
        <NumberField
          {...EDIT_GESTURE}
          label={t('sequencer.slope')}
          {...rowState(t('sequencer.slopeHint'), waiting('slope'))}
          scId="sequencer.arrive"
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
            label={t('sequencer.arrive')}
            {...rowState(t('sequencer.arriveHint'), waiting('arrive'))}
            scId="sequencer.arrive"
            value={shown.arrive}
            onChange={arrive => edit({ arrive, channel: 0 }, true)}
          />
          <NumberField
            {...EDIT_GESTURE}
            label={t('sequencer.leave')}
            {...rowState(t('sequencer.leaveHint'), waiting('leave'))}
            scId="sequencer.leave"
            value={shown.leave}
            onChange={leave => edit({ leave, channel: 0 }, true)}
          />
        </>
      )}
    </PropertySection>
  )
}
