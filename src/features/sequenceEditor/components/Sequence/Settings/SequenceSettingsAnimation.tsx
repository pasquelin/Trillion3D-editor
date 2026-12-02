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
import { KIND_ICON } from '@/features/content/kindStyle'
import { rowState } from '@/components/fieldDisabled'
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
      scId="sequenceEditor.animation"
      actions={
        <ToolButton
          icon={mdiDeleteOutline}
          label={t('sequenceEditor.removeAnimation')}
          description={t('sequenceEditor.removeAnimationHint')}
          tooltip={TIP_LEFT}
          variant="header"
          onClick={() => act('levelSequence.removeAnimation', { path, sectionIds: [section.id] })}
        />
      }
    >
      <AssetField
        label={t('sequenceEditor.clip')}
        hint={HINT_LEFT(t('sequenceEditor.clipHint'))}
        scId="sequenceEditor.animClip"
        value={section.clip}
        accepts={MODELS}
        files={NO_FILES}
        extras={choices}
        look="icon"
        // A clip, though taken through its model: the glyph a clip held wears (`clipChoiceOf`).
        acceptsIcon={KIND_ICON.animationGraph}
        clearable={false}
        // A drop takes only a motion the section can play: a model dropped is no clip.
        onChange={clip => clip !== null && edit({ clip })}
      />
      <SequenceTimeFields
        clip={section}
        fields={{
          start: { scId: 'sequenceEditor.animStart', hint: t('sequenceEditor.animStartHint') },
          offset: { scId: 'sequenceEditor.animOffset', hint: t('sequenceEditor.animOffsetHint') },
          duration: {
            scId: 'sequenceEditor.animDuration',
            hint: t('sequenceEditor.animDurationHint'),
          },
        }}
        edit={edit}
      />
      <SliderField
        {...EDIT_GESTURE}
        label={t('inspector.speed')}
        hint={HINT_LEFT(t('sequenceEditor.playRateHint'))}
        scId="sequenceEditor.animRate"
        value={section.playRate}
        min={SECTION_RATE.min}
        max={SECTION_RATE.max}
        step={0.1}
        onReset={resetTo(section.playRate, NORMAL_RATE, playRate => edit({ playRate }))}
        onChange={playRate => edit({ playRate })}
      />
      <ToggleField
        label={t('inspector.clipLoop')}
        {...rowState(
          t('sequenceEditor.animLoopHint'),
          loops ? undefined : t('sequenceEditor.needs.loop'),
        )}
        scId="sequenceEditor.animLoop"
        value={section.loop}
        onChange={loop => edit({ loop })}
      />
      <ToggleField
        label={t('sequenceEditor.animReverse')}
        hint={HINT_LEFT(t('sequenceEditor.animReverseHint'))}
        scId="sequenceEditor.animReverse"
        value={section.reverse === true}
        onChange={reverse => edit({ reverse })}
      />
      <NumberField
        {...EDIT_GESTURE}
        label={t('sequenceEditor.animEndOffset')}
        hint={HINT_LEFT(t('sequenceEditor.animEndOffsetHint'))}
        scId="sequenceEditor.animEndOffset"
        value={usToSeconds(section.endOffset ?? 0)}
        min={0}
        step={TIME_STEP}
        onChange={endOffset => edit({ endOffset })}
      />
      <NumberField
        {...EDIT_GESTURE}
        label={t('sequenceEditor.animFirstLap')}
        hint={HINT_LEFT(t('sequenceEditor.animFirstLapHint'))}
        scId="sequenceEditor.animFirstLap"
        value={usToSeconds(section.firstLoopStartOffset ?? 0)}
        min={0}
        step={TIME_STEP}
        onChange={firstLoopStartOffset => edit({ firstLoopStartOffset })}
      />
      <NumberField
        {...EDIT_GESTURE}
        label={t('sequenceEditor.fadeIn')}
        hint={HINT_LEFT(t('sequenceEditor.fadeInHint'))}
        scId="sequenceEditor.animFadeIn"
        value={usToSeconds(section.fadeIn)}
        min={0}
        max={usToSeconds(section.duration)}
        step={TIME_STEP}
        onChange={fadeIn => edit({ fadeIn })}
      />
      <NumberField
        {...EDIT_GESTURE}
        label={t('sequenceEditor.fadeOut')}
        hint={HINT_LEFT(t('sequenceEditor.fadeOutHint'))}
        scId="sequenceEditor.animFadeOut"
        value={usToSeconds(section.fadeOut)}
        min={0}
        max={usToSeconds(section.duration)}
        step={TIME_STEP}
        onChange={fadeOut => edit({ fadeOut })}
      />
      {/* One lane leaves nowhere to move to; the band's header adds another. */}
      <SelectField<string>
        label={t('sequenceEditor.lane')}
        {...rowState(
          t('sequenceEditor.laneHint'),
          lonely ? t('sequenceEditor.needs.lane') : undefined,
        )}
        scId="sequenceEditor.animLane"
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
