import type { TFunction } from 'i18next'
import { useTranslation } from 'react-i18next'
import { NumberField } from '@/components/NumberField'
import { PropertySection } from '@/components/PropertySection'
import { SliderField } from '@/components/SliderField'
import { ToggleField } from '@/components/ToggleField'
import { act } from '@/core/actions/registry'
import { ChoiceRow } from '@/components/rows'
import { needSentence, type Need } from '@/features/details/fieldNeeds'
import { rowState } from '@/components/fieldDisabled'
import { HINT_LEFT } from '@/helpers/tooltip'
import {
  INTERPOLATIONS,
  TANGENT_MODES,
  trackFacts,
  trackKey,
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
import { trackWords } from '../../../trackWords'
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

type Slider = { min: number; max: number; step: number }
/** A range a key's value is drawn in: a slider's, or a floor alone. */
type Range = Slider | { min: number }

/** A colour picked, keyed in sRGB from 0 to 1 and held to it where the engine writes it, converted
 *  to linear light there (`heldColour`, `sequenceSpec.ts`). */
const COLOR_CHANNEL: Slider = { min: 0, max: 1, step: 0.01 }

/**
 * The fields with a known range: a lens's angle, the camera actor's own (`CameraActor.fov`,
 * `level.ts`), and a light's strength, held at zero and up where it is written (`FLOORS`,
 * `sequenceSpec.ts`).
 */
const FIELD_RANGE: Readonly<Record<string, Range>> = {
  'camera.fov': { min: 10, max: 150, step: 1 },
  'light.intensity': { min: 0 },
}

/** What a channel of `track` is called and what it holds, and the range its keys take. */
function channelOf(t: TFunction, track: SequenceTrack, name: string) {
  const field = track.property === 'field' ? trackWords(t, track) : null
  const single = trackFacts(track).channels.length === 1
  // A field's one value bears the field's name; a colour's channels and a property's their own,
  // a scale per channel saying what its field does — its channels are no share from 0 to 1.
  const scale = track.property === 'field' && track.type === 'linearColor'
  const label = field && single ? field.label : t(`sequencer.channel.${name}`)
  const hint = field && (single || scale) ? field.hint : t(`sequencer.channelHint.${name}`)
  const range = track.property === 'field' && track.type === 'color' ? COLOR_CHANNEL : undefined
  return { label, hint, range: range ?? FIELD_RANGE[trackKey(track)] }
}

/** From where a held channel reads as on (a bool track reads a key at 0.5 or more as on). */
const HELD_ON = 0.5

/** One channel's value at the key, by the control its range asks. */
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
  const { label, hint, range } = channelOf(t, track, name)
  const shared = { label, hint: HINT_LEFT(hint), scId: `sequencer.value.${name}` }
  if (holds)
    return (
      <ToggleField {...shared} value={value >= HELD_ON} onChange={on => onChange(on ? 1 : 0)} />
    )
  if (range && 'max' in range)
    return (
      <SliderField {...EDIT_GESTURE} {...shared} {...range} value={value} onChange={onChange} />
    )
  return (
    <NumberField {...EDIT_GESTURE} {...shared} value={value} min={range?.min} onChange={onChange} />
  )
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
