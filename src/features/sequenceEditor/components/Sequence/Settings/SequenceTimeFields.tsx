import { useTranslation } from 'react-i18next'
import { usToSeconds, type Us } from '@shared/domain/time'
import { NumberField } from '@/components/NumberField'
import { EDIT_GESTURE } from '@/core/gesture'
import { HINT_LEFT } from '@/helpers/tooltip'

/** A frame of 25 images a second: the step a time field of the Sequence editor moves by. */
export const TIME_STEP = 0.04

export type SequenceTimeFieldsProps = {
  clip: { start: Us; offset: Us; duration: Us }
  /** Each field's settings-search id, and what it does to this kind of clip. */
  fields: Record<'start' | 'offset' | 'duration', { scId: string; hint: string }>
  edit: (change: { time?: number; offset?: number; duration?: number }) => void
}

/** When a clip starts on the sequence's clock, from where in what it plays, and for how long. */
export function SequenceTimeFields({ clip, fields, edit }: SequenceTimeFieldsProps) {
  const { t } = useTranslation()
  return (
    <>
      <NumberField
        {...EDIT_GESTURE}
        label={t('sequenceEditor.start')}
        hint={HINT_LEFT(fields.start.hint)}
        scId={fields.start.scId}
        value={usToSeconds(clip.start)}
        min={0}
        step={TIME_STEP}
        onChange={time => edit({ time })}
      />
      <NumberField
        {...EDIT_GESTURE}
        label={t('sequenceEditor.offset')}
        hint={HINT_LEFT(fields.offset.hint)}
        scId={fields.offset.scId}
        value={usToSeconds(clip.offset)}
        min={0}
        step={TIME_STEP}
        onChange={offset => edit({ offset })}
      />
      <NumberField
        {...EDIT_GESTURE}
        label={t('sequenceEditor.duration')}
        hint={HINT_LEFT(fields.duration.hint)}
        scId={fields.duration.scId}
        value={usToSeconds(clip.duration)}
        min={TIME_STEP}
        step={TIME_STEP}
        onChange={duration => edit({ duration })}
      />
    </>
  )
}
