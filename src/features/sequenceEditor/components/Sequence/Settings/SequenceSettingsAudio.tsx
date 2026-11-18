import { mdiDeleteOutline } from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { nameOf } from '@shared/domain/folder'
import { usToSeconds } from '@shared/domain/time'
import { NumberField } from '@/components/NumberField'
import { PropertySection } from '@/components/PropertySection'
import { SliderField } from '@/components/SliderField'
import { ToggleField } from '@/components/ToggleField'
import { ToolButton } from '@/components/ToolButton'
import { act } from '@/core/actions/registry'
import { EDIT_GESTURE } from '@/core/gesture'
import { ChoiceRow } from '@/components/rows'
import { resetTo } from '@/helpers/resetTo'
import { HINT_LEFT, TIP_LEFT } from '@/helpers/tooltip'
import type { SequenceAudio } from '@/model/sequence'
import { MIX_GROUPS, type MixGroup } from '@/model/sound'
import { SequenceTimeFields, TIME_STEP } from './SequenceTimeFields'

/** The gain a sound is laid at (`levelSequence.addAudio`): the file's own loudness. */
const AS_THE_FILE_IS = 1

/** The picked sound: when it starts, from where in its file, for how long, how loud. */
export function SequenceSettingsAudio({ path, sound }: { path: string; sound: SequenceAudio }) {
  const { t } = useTranslation()
  const edit = (change: Record<string, unknown>) =>
    act('levelSequence.editAudio', { path, audioId: sound.id, ...change })

  return (
    <PropertySection
      title={nameOf(sound.path)}
      scId="sequenceEditor.sound"
      actions={
        <ToolButton
          icon={mdiDeleteOutline}
          label={t('sequenceEditor.removeAudio')}
          description={t('sequenceEditor.removeAudioHint')}
          tooltip={TIP_LEFT}
          variant="header"
          onClick={() => act('levelSequence.removeAudio', { path, audioIds: [sound.id] })}
        />
      }
    >
      <SequenceTimeFields
        clip={sound}
        fields={{
          start: { scId: 'sequenceEditor.soundStart', hint: t('sequenceEditor.soundStartHint') },
          offset: { scId: 'sequenceEditor.soundOffset', hint: t('sequenceEditor.offsetHint') },
          duration: {
            scId: 'sequenceEditor.soundDuration',
            hint: t('sequenceEditor.soundDurationHint'),
          },
        }}
        edit={edit}
      />
      <SliderField
        {...EDIT_GESTURE}
        label={t('sequenceEditor.volume')}
        hint={HINT_LEFT(t('sequenceEditor.volumeHint'))}
        scId="sequenceEditor.soundVolume"
        value={sound.volume}
        min={0}
        max={4}
        step={0.05}
        onReset={resetTo(sound.volume, AS_THE_FILE_IS, volume => edit({ volume }))}
        onChange={volume => edit({ volume })}
      />
      <ToggleField
        label={t('sequenceEditor.soundLoop')}
        hint={HINT_LEFT(t('sequenceEditor.soundLoopHint'))}
        scId="sequenceEditor.soundLoop"
        value={sound.loop === true}
        onChange={loop => edit({ loop })}
      />
      <NumberField
        {...EDIT_GESTURE}
        label={t('sequenceEditor.soundEaseIn')}
        hint={HINT_LEFT(t('sequenceEditor.soundEaseInHint'))}
        scId="sequenceEditor.soundEaseIn"
        value={usToSeconds(sound.easeIn ?? 0)}
        min={0}
        step={TIME_STEP}
        onChange={easeIn => edit({ easeIn })}
      />
      <NumberField
        {...EDIT_GESTURE}
        label={t('sequenceEditor.soundEaseOut')}
        hint={HINT_LEFT(t('sequenceEditor.soundEaseOutHint'))}
        scId="sequenceEditor.soundEaseOut"
        value={usToSeconds(sound.easeOut ?? 0)}
        min={0}
        step={TIME_STEP}
        onChange={easeOut => edit({ easeOut })}
      />
      <ChoiceRow<MixGroup>
        label={t('sound.playback.group')}
        hint={t('sound.playbackHints.group')}
        scId="sequenceEditor.soundGroup"
        value={sound.group ?? 'master'}
        options={MIX_GROUPS}
        prefix="sound.groups."
        onChange={group => edit({ group })}
      />
    </PropertySection>
  )
}
