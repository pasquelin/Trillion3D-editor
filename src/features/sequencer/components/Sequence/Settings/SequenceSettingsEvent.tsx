import { mdiDeleteOutline } from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { SEQUENCES } from '@shared/domain/asset'
import { usToSeconds } from '@shared/domain/time'
import { AssetField } from '@/components/AssetField/AssetField'
import { NumberField } from '@/components/NumberField'
import { PropertySection } from '@/components/PropertySection'
import { TextField } from '@/components/TextField'
import { ToggleField } from '@/components/ToggleField'
import { ToolButton } from '@/components/ToolButton'
import { act } from '@/core/actions/registry'
import { ThenChoiceRows } from '@/features/details/ChangeSceneSection'
import { HINT_LEFT, TIP_LEFT } from '@/helpers/tooltip'
import { EVENT_THEN_KINDS, type EventThen, type SequenceEvent } from '@/model/sequence'
import { EDIT_GESTURE, ownGesture } from '@/core/gesture'
import { TIME_STEP } from './SequenceTimeFields'

/**
 * The words a Sequence Player says: an event's « then » offers the same three ends, and names the
 * sequence it plays as the player names its own.
 */
const ENDS = 'details.sequencePlayer.'

/** The picked event: the message it puts on the game's bus, and when. */
export function SequenceSettingsEvent({ path, event }: { path: string; event: SequenceEvent }) {
  const { t } = useTranslation()
  const edit = (change: Record<string, unknown>) =>
    act('levelSequence.editEvent', { path, eventId: event.id, ...change })

  return (
    <PropertySection
      title={t('sequencer.event')}
      scId="sequencer.event"
      actions={
        <ToolButton
          icon={mdiDeleteOutline}
          label={t('sequencer.removeEvent')}
          description={t('sequencer.removeEventHint')}
          tooltip={TIP_LEFT}
          variant="header"
          onClick={() => act('levelSequence.removeEvent', { path, eventIds: [event.id] })}
        />
      }
    >
      <TextField
        {...EDIT_GESTURE}
        label={t('sequencer.eventName')}
        hint={HINT_LEFT(t('sequencer.eventNameHint'))}
        scId="sequencer.eventName"
        value={event.name}
        onChange={name => name.trim() && edit({ name: name.trim() })}
      />
      <NumberField
        {...EDIT_GESTURE}
        label={t('sequencer.time')}
        hint={HINT_LEFT(t('sequencer.eventTimeHint'))}
        scId="sequencer.eventTime"
        value={usToSeconds(event.at)}
        min={0}
        step={TIME_STEP}
        onChange={time => edit({ time })}
      />
      <NumberField
        {...EDIT_GESTURE}
        label={t('sequencer.eventRepeat')}
        hint={HINT_LEFT(t('sequencer.eventRepeatHint'))}
        scId="sequencer.eventRepeat"
        value={usToSeconds(event.until ?? event.at)}
        min={usToSeconds(event.at)}
        step={TIME_STEP}
        // Not past its own time, it is told once again.
        onChange={until => edit({ until: until > usToSeconds(event.at) ? until : null })}
      />
      <ToggleField
        label={t('sequencer.eventForwards')}
        hint={HINT_LEFT(t('sequencer.eventForwardsHint'))}
        scId="sequencer.eventForwards"
        value={event.fireForwards !== false}
        onChange={fireForwards => edit({ fireForwards })}
      />
      <ToggleField
        label={t('sequencer.eventBackwards')}
        hint={HINT_LEFT(t('sequencer.eventBackwardsHint'))}
        scId="sequencer.eventBackwards"
        value={event.fireBackwards !== false}
        onChange={fireBackwards => edit({ fireBackwards })}
      />
      <EventThenRows then={event.then} onChange={then => edit({ then })} />
    </PropertySection>
  )
}

/**
 * Then: what the game does as the head passes the event, besides telling it — nothing, take the
 * player to a scene and a Player Start there, or play a sequence —, as a Sequence Player's end
 * offers. Another choice starts with nothing named.
 */
function EventThenRows({
  then,
  onChange,
}: {
  then: EventThen | undefined
  onChange(then: EventThen | null): void
}) {
  const { t } = useTranslation()
  return (
    <>
      <ThenChoiceRows
        value={then}
        kinds={EVENT_THEN_KINDS}
        label={t(`${ENDS}then`)}
        hint={t('sequencer.eventThenHint')}
        prefix={`${ENDS}ends.`}
        scId="sequencer.eventThen"
        sceneHint={t('sequencer.eventSceneHint')}
        sceneScId="sequencer.eventScene"
        startScId="sequencer.eventStart"
        onChange={onChange}
      />
      {then?.kind === 'playSequence' && (
        <AssetField
          label={t(`${ENDS}sequence`)}
          value={then.sequence || null}
          accepts={SEQUENCES}
          emptyLabel={t(`${ENDS}noSequence`)}
          hint={HINT_LEFT(t('sequencer.eventSequenceHint'))}
          scId="sequencer.eventSequence"
          onChange={ownGesture((sequence: string | null) =>
            onChange({ kind: 'playSequence', ...(sequence ? { sequence } : {}) }),
          )}
        />
      )}
    </>
  )
}
