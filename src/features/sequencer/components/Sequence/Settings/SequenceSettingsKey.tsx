import { useTranslation } from 'react-i18next'
import { NumberField } from '@/components/NumberField'
import { PropertySection } from '@/components/PropertySection'
import { SelectField } from '@/components/SelectField'
import { SliderField } from '@/components/SliderField'
import { ToggleField } from '@/components/ToggleField'
import { act } from '@/core/actions/registry'
import { needSentence, type Need } from '@/features/details/fieldNeeds'
import { tipOf } from '@/components/fieldDisabled'
import { choicesOf } from '@/features/shell/unionChoices'
import { HINT_LEFT } from '@/helpers/tooltip'
import {
  INTERPOLATIONS,
  TANGENT_MODES,
  TRACK_FACTS,
  type Interpolation,
  type Sequence,
  type TangentMode,
} from '@/model/sequence'
import { trackById, type KeyAt } from '@/model/sequenceEdits'
import { usToSeconds } from '@shared/domain/time'
import { EDIT_GESTURE } from '@/core/gesture'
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

/**
 * The channels with a known range: a colour's, which the runtime holds to 0–1 in sRGB
 * (`packedOfChannels`), and a lens's, the camera actor's own (`CameraActor.fov`, `level.ts`).
 */
const COLOR_CHANNEL = { min: 0, max: 1, step: 0.01 }
const CHANNEL_RANGE: Readonly<Record<string, { min: number; max: number; step: number }>> = {
  r: COLOR_CHANNEL,
  g: COLOR_CHANNEL,
  b: COLOR_CHANNEL,
  fov: { min: 10, max: 150, step: 1 },
}

/** From where a held channel reads as on (`applyProperty`, `sequencePlayer.ts`). */
const HELD_ON = 0.5

/** One channel's value at the key, by the control its range asks. */
function KeyValueField({
  name,
  value,
  holds,
  onChange,
}: {
  name: string
  value: number
  holds: boolean
  onChange: (value: number) => void
}) {
  const { t } = useTranslation()
  const shared = {
    label: t(`sequencer.channel.${name}`),
    hint: HINT_LEFT(t(`sequencer.channelHint.${name}`)),
    scId: `sequencer.value.${name}`,
  }
  if (holds)
    return (
      <ToggleField {...shared} value={value >= HELD_ON} onChange={on => onChange(on ? 1 : 0)} />
    )
  const range = CHANNEL_RANGE[name]
  if (range)
    return (
      <SliderField {...EDIT_GESTURE} {...shared} {...range} value={value} onChange={onChange} />
    )
  return (
    <NumberField
      {...EDIT_GESTURE}
      {...shared}
      value={value}
      // The runtime holds a light's intensity at zero and up (`applyProperty`).
      min={name === 'intensity' ? 0 : undefined}
      onChange={onChange}
    />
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
  const names = TRACK_FACTS[track.property].channels
  const atKey = track.channels.map(channel => channel.keys.find(key => key.time === first.time))
  const shown = atKey.find(key => key !== undefined)
  if (!shown) return null
  const holds = TRACK_FACTS[track.property].holds === true
  const ref = [{ trackId: first.trackId, time: usToSeconds(first.time) }]
  const edit = (change: Record<string, unknown>, only?: boolean) =>
    act('levelSequence.editKeys', { path, ...(only ? { keys: ref } : {}), ...change })
  const interpolations = choicesOf(INTERPOLATIONS, 'sequencer.interpolations.', t)
  const tangentModes = choicesOf(TANGENT_MODES, 'sequencer.tangentModes.', t)
  const others = keys.slice(1).flatMap(key => {
    const at = trackById(sequence, key.trackId)
    return at ? [{ track: at.track, time: key.time }] : []
  })
  const waits = keyWaits([{ track, time: first.time }, ...others])
  const waiting = (row: keyof typeof waits) => {
    const wait = waits[row]
    return wait ? needSentence(t, KEY_NEEDS[wait], null) : undefined
  }
  // A slope is edited on one curve: a track of several channels has them in the curve editor.
  const slopes = names.length === 1
  const twoSlopes = shown.tangentMode === 'break'

  return (
    <PropertySection title={t('sequencer.key')} scId="sequencer.key">
      {!holds && (
        <SelectField<Interpolation>
          label={t('sequencer.interpolation')}
          hint={tipOf(
            `${t('sequencer.interpolationHint')} ${interpolations.hintOf(shown.interpolation)}`,
            waiting('interpolation'),
          )}
          disabled={waits.interpolation !== null}
          scId="sequencer.interpolation"
          value={shown.interpolation}
          options={interpolations.options}
          onChange={interpolation => edit({ interpolation })}
        />
      )}
      {!holds && (
        <SelectField<TangentMode>
          label={t('sequencer.tangents')}
          hint={tipOf(
            `${t('sequencer.tangentsHint')} ${tangentModes.hintOf(shown.tangentMode)}`,
            waiting('tangents'),
          )}
          disabled={waits.tangents !== null}
          scId="sequencer.tangents"
          value={shown.tangentMode}
          options={tangentModes.options}
          onChange={tangentMode => edit({ tangentMode })}
        />
      )}
      {names.map((name, channel) => {
        const key = atKey[channel]
        return key ? (
          <KeyValueField
            key={name}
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
          hint={tipOf(t('sequencer.slopeHint'), waiting('slope'))}
          disabled={waits.slope !== null}
          scId="sequencer.arrive"
          value={shown.arrive}
          onChange={arrive => edit({ arrive, channel: 0 }, true)}
        />
      )}
      {slopes && !holds && twoSlopes && (
        <>
          <NumberField
            {...EDIT_GESTURE}
            label={t('sequencer.arrive')}
            hint={tipOf(t('sequencer.arriveHint'), waiting('arrive'))}
            disabled={waits.arrive !== null}
            scId="sequencer.arrive"
            value={shown.arrive}
            onChange={arrive => edit({ arrive, channel: 0 }, true)}
          />
          <NumberField
            {...EDIT_GESTURE}
            label={t('sequencer.leave')}
            hint={tipOf(t('sequencer.leaveHint'), waiting('leave'))}
            disabled={waits.leave !== null}
            scId="sequencer.leave"
            value={shown.leave}
            onChange={leave => edit({ leave, channel: 0 }, true)}
          />
        </>
      )}
    </PropertySection>
  )
}
