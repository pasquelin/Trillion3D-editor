import { mdiDeleteOutline } from '@mdi/js'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { MODELS } from '@shared/domain/asset'
import { usToSeconds } from '@shared/domain/time'
import { NumberField } from '@/components/NumberField'
import { PropertySection } from '@/components/PropertySection'
import { AssetField } from '@/components/AssetField/AssetField'
import { SelectField } from '@/components/SelectField'
import { SliderField } from '@/components/SliderField'
import { ToggleField } from '@/components/ToggleField'
import { ToolButton } from '@/components/ToolButton'
import { act } from '@/core/actions/registry'
import { EDIT_GESTURE } from '@/core/gesture'
import { useViewportClips } from '@/features/animation/viewportClips'
import { tipOf } from '@/components/fieldDisabled'
import { resetTo } from '@/helpers/resetTo'
import { HINT_LEFT, TIP_LEFT } from '@/helpers/tooltip'
import { clipChoiceOf, useSectionClips } from '@/hooks/useSectionClips'
import { SECTION_RATE } from '@/model/sequence'
import type { SectionAt } from '@/model/sequenceEdits'
import { sectionReachesClipEnd } from './sequenceFieldUses'
import { SequenceTimeFields, TIME_STEP } from './SequenceTimeFields'

/** A clip of the project is a glTF of motions (`MODELS`); the field lists the section's own
 *  choices alone. */
const NO_FILES: readonly string[] = []

/** What a section plays at until it is told otherwise (`levelSequence.addAnimation`). */
const NORMAL_RATE = 1

/**
 * The picked animation section — its section properties, ADS's block settings: its clip,
 * when it starts, from where in the clip, for how long, how fast, whether it loops, how it blends
 * in and out, and the lane it plays on. A loop that never reaches the clip's end, and
 * a lane with no other to move to are greyed with what to do first.
 */
export function SequenceSettingsAnimation({ path, found }: { path: string; found: SectionAt }) {
  const { t } = useTranslation()
  const { section, track, lane, binding } = found
  const clips = useSectionClips(binding.actorId)
  const edit = (change: Record<string, unknown>) =>
    act('levelSequence.editAnimation', { path, sectionId: section.id, ...change })
  const offered = clips.some(one => one.clip === section.clip)
    ? clips
    : [{ clip: section.clip, label: section.clip, hint: '' }, ...clips]
  const choices = useMemo(
    () => offered.map(one => clipChoiceOf(one.clip, one.label, { hint: one.hint || undefined })),
    [offered],
  )
  const lonely = track.lanes.length < 2
  const ownClips = useViewportClips(state => state.byActor[binding.actorId])
  const loops = sectionReachesClipEnd(
    section,
    ownClips?.find(one => one.name === section.clip)?.duration,
  )

  return (
    <PropertySection
      title={offered.find(one => one.clip === section.clip)?.label ?? section.clip}
      scId="sequencer.animation"
      actions={
        <ToolButton
          icon={mdiDeleteOutline}
          label={t('sequencer.removeAnimation')}
          description={t('sequencer.removeAnimationHint')}
          tooltip={TIP_LEFT}
          variant="header"
          onClick={() => act('levelSequence.removeAnimation', { path, sectionIds: [section.id] })}
        />
      }
    >
      <AssetField
        label={t('sequencer.clip')}
        hint={HINT_LEFT(t('sequencer.clipHint'))}
        scId="sequencer.animClip"
        value={section.clip}
        accepts={MODELS}
        files={NO_FILES}
        extras={choices}
        look="icon"
        clearable={false}
        // A drop takes only a motion the section can play: a model dropped is no clip.
        onChange={clip => clip !== null && edit({ clip })}
      />
      <SequenceTimeFields
        clip={section}
        fields={{
          start: { scId: 'sequencer.animStart', hint: t('sequencer.animStartHint') },
          offset: { scId: 'sequencer.animOffset', hint: t('sequencer.animOffsetHint') },
          duration: { scId: 'sequencer.animDuration', hint: t('sequencer.animDurationHint') },
        }}
        edit={edit}
      />
      <SliderField
        {...EDIT_GESTURE}
        label={t('inspector.speed')}
        hint={HINT_LEFT(t('sequencer.playRateHint'))}
        scId="sequencer.animRate"
        value={section.playRate}
        min={SECTION_RATE.min}
        max={SECTION_RATE.max}
        step={0.1}
        onReset={resetTo(section.playRate, NORMAL_RATE, playRate => edit({ playRate }))}
        onChange={playRate => edit({ playRate })}
      />
      <ToggleField
        label={t('inspector.clipLoop')}
        hint={tipOf(t('sequencer.animLoopHint'), loops ? undefined : t('sequencer.needs.loop'))}
        disabled={!loops}
        scId="sequencer.animLoop"
        value={section.loop}
        onChange={loop => edit({ loop })}
      />
      <ToggleField
        label={t('sequencer.animReverse')}
        hint={HINT_LEFT(t('sequencer.animReverseHint'))}
        scId="sequencer.animReverse"
        value={section.reverse === true}
        onChange={reverse => edit({ reverse })}
      />
      <NumberField
        {...EDIT_GESTURE}
        label={t('sequencer.animEndOffset')}
        hint={HINT_LEFT(t('sequencer.animEndOffsetHint'))}
        scId="sequencer.animEndOffset"
        value={usToSeconds(section.endOffset ?? 0)}
        min={0}
        step={TIME_STEP}
        onChange={endOffset => edit({ endOffset })}
      />
      <NumberField
        {...EDIT_GESTURE}
        label={t('sequencer.animFirstLap')}
        hint={HINT_LEFT(t('sequencer.animFirstLapHint'))}
        scId="sequencer.animFirstLap"
        value={usToSeconds(section.firstLoopStartOffset ?? 0)}
        min={0}
        step={TIME_STEP}
        onChange={firstLoopStartOffset => edit({ firstLoopStartOffset })}
      />
      <NumberField
        {...EDIT_GESTURE}
        label={t('sequencer.fadeIn')}
        hint={HINT_LEFT(t('sequencer.fadeInHint'))}
        scId="sequencer.animFadeIn"
        value={usToSeconds(section.fadeIn)}
        min={0}
        max={usToSeconds(section.duration)}
        step={TIME_STEP}
        onChange={fadeIn => edit({ fadeIn })}
      />
      <NumberField
        {...EDIT_GESTURE}
        label={t('sequencer.fadeOut')}
        hint={HINT_LEFT(t('sequencer.fadeOutHint'))}
        scId="sequencer.animFadeOut"
        value={usToSeconds(section.fadeOut)}
        min={0}
        max={usToSeconds(section.duration)}
        step={TIME_STEP}
        onChange={fadeOut => edit({ fadeOut })}
      />
      {/* One lane leaves nowhere to move to; the band's header adds another. */}
      <SelectField<string>
        label={t('sequencer.lane')}
        hint={tipOf(t('sequencer.laneHint'), lonely ? t('sequencer.needs.lane') : undefined)}
        disabled={lonely}
        scId="sequencer.animLane"
        value={lane.id}
        options={track.lanes.map((one, index) => ({
          value: one.id,
          label: t('animation.lane', { index: index + 1 }),
        }))}
        onChange={laneId => edit({ laneId })}
      />
    </PropertySection>
  )
}
