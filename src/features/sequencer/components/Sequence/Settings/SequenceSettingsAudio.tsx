import { mdiDeleteOutline } from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { nameOf } from '@shared/domain/folder'
import { usToSeconds } from '@shared/domain/time'
import { NumberField } from '@/components/NumberField'
import { PropertySection } from '@/components/PropertySection'
import { SelectField } from '@/components/SelectField'
import { SliderField } from '@/components/SliderField'
import { ToggleField } from '@/components/ToggleField'
import { ToolButton } from '@/components/ToolButton'
import { act } from '@/core/actions/registry'
import { EDIT_GESTURE } from '@/core/gesture'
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
      scId="sequencer.sound"
      actions={
        <ToolButton
          icon={mdiDeleteOutline}
          label={t('sequencer.removeAudio')}
          description={t('sequencer.removeAudioHint')}
          tooltip={TIP_LEFT}
          variant="header"
          onClick={() => act('levelSequence.removeAudio', { path, audioIds: [sound.id] })}
        />
      }
    >
      <SequenceTimeFields
        clip={sound}
        fields={{
          start: { scId: 'sequencer.soundStart', hint: t('sequencer.soundStartHint') },
          offset: { scId: 'sequencer.soundOffset', hint: t('sequencer.offsetHint') },
          duration: { scId: 'sequencer.soundDuration', hint: t('sequencer.soundDurationHint') },
        }}
        edit={edit}
      />
      <SliderField
        {...EDIT_GESTURE}
        label={t('sequencer.volume')}
        hint={HINT_LEFT(t('sequencer.volumeHint'))}
        scId="sequencer.soundVolume"
        value={sound.volume}
        min={0}
        max={4}
        step={0.05}
        onReset={resetTo(sound.volume, AS_THE_FILE_IS, volume => edit({ volume }))}
        onChange={volume => edit({ volume })}
      />
      <ToggleField
        label={t('sequencer.soundLoop')}
        hint={HINT_LEFT(t('sequencer.soundLoopHint'))}
        scId="sequencer.soundLoop"
        value={sound.loop === true}
        onChange={loop => edit({ loop })}
      />
      <NumberField
        {...EDIT_GESTURE}
        label={t('sequencer.soundEaseIn')}
        hint={HINT_LEFT(t('sequencer.soundEaseInHint'))}
        scId="sequencer.soundEaseIn"
        value={usToSeconds(sound.easeIn ?? 0)}
        min={0}
        step={TIME_STEP}
        onChange={easeIn => edit({ easeIn })}
      />
      <NumberField
        {...EDIT_GESTURE}
        label={t('sequencer.soundEaseOut')}
        hint={HINT_LEFT(t('sequencer.soundEaseOutHint'))}
        scId="sequencer.soundEaseOut"
        value={usToSeconds(sound.easeOut ?? 0)}
        min={0}
        step={TIME_STEP}
        onChange={easeOut => edit({ easeOut })}
      />
      <SelectField<MixGroup>
        label={t('sound.playback.group')}
        hint={HINT_LEFT(t('sound.playbackHints.group'))}
        scId="sequencer.soundGroup"
        value={sound.group ?? 'master'}
        options={MIX_GROUPS.map(group => ({ value: group, label: t(`sound.groups.${group}`) }))}
        onChange={group => edit({ group })}
      />
    </PropertySection>
  )
}
