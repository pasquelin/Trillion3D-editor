import { mdiDeleteOutline } from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { usToSeconds } from '@shared/domain/time'
import { NumberField } from '@/components/NumberField'
import { PropertySection } from '@/components/PropertySection'
import { TextField } from '@/components/TextField'
import { ToggleField } from '@/components/ToggleField'
import { ToolButton } from '@/components/ToolButton'
import { act } from '@/core/actions/registry'
import { HINT_LEFT, TIP_LEFT } from '@/helpers/tooltip'
import type { SequenceEvent } from '@/model/sequence'
import { EDIT_GESTURE } from '@/core/gesture'
import { TIME_STEP } from './SequenceTimeFields'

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
    </PropertySection>
  )
}
