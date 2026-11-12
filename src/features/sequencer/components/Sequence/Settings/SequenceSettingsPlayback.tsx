import { mdiTargetAccount } from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { frameDuration, usToSeconds } from '@shared/domain/time'
import { NumberField } from '@/components/NumberField'
import { PropertyLine } from '@/components/PropertyLine'
import { PropertySection } from '@/components/PropertySection'
import { ToggleField } from '@/components/ToggleField'
import { ToolButton } from '@/components/ToolButton'
import { act } from '@/core/actions/registry'
import { tipOf } from '@/components/fieldDisabled'
import { HINT_LEFT, TIP_LEFT } from '@/helpers/tooltip'
import { MAX_FPS, MAX_PLAY_RATE, MIN_FPS, type Sequence } from '@/model/sequence'
import { useLevelStore } from '@/stores/level'
import { EDIT_GESTURE } from '@/core/gesture'
import { TIME_STEP } from './SequenceTimeFields'

/** The playback range, display rate, loop and auto-play — saved with the sequence. */
export function SequenceSettingsPlayback({ path, sequence }: { path: string; sequence: Sequence }) {
  const { t } = useTranslation()
  const level = useLevelStore(state => state.level)
  const own = level && level.id === sequence.levelId ? level : null
  const set = (change: Record<string, unknown>) =>
    act('levelSequence.settings', { path, ...change })
  // The range ends after it starts (`Sequence`), by a frame at least (`levelSequence.rangeToPlayhead`).
  const frame = usToSeconds(frameDuration(sequence.fps))
  const sceneless = sequence.levelId === null

  return (
    <PropertySection title={t('sequencer.playback')} scId="sequencer.playback">
      <NumberField
        {...EDIT_GESTURE}
        label={t('sequencer.start')}
        hint={HINT_LEFT(t('sequencer.startHint'))}
        scId="sequencer.start"
        value={usToSeconds(sequence.start)}
        min={0}
        max={usToSeconds(sequence.end) - frame}
        step={TIME_STEP}
        onChange={start => set({ start })}
      />
      <NumberField
        {...EDIT_GESTURE}
        label={t('sequencer.end')}
        hint={HINT_LEFT(t('sequencer.endHint'))}
        scId="sequencer.end"
        value={usToSeconds(sequence.end)}
        min={usToSeconds(sequence.start) + frame}
        step={TIME_STEP}
        onChange={end => set({ end })}
      />
      <ToggleField
        label={t('animation.loop')}
        hint={HINT_LEFT(t('animation.loopHint'))}
        scId="sequencer.loop"
        value={sequence.loop}
        onChange={loop => set({ loop })}
      />
      <NumberField
        {...EDIT_GESTURE}
        label={t('sequencer.sequenceRate')}
        hint={HINT_LEFT(t('sequencer.sequenceRateHint'))}
        scId="sequencer.playRate"
        value={sequence.playRate}
        min={0.1}
        max={MAX_PLAY_RATE}
        step={0.1}
        onChange={playRate => set({ playRate })}
      />
      <ToggleField
        label={t('sequencer.holdEnd')}
        hint={HINT_LEFT(t('sequencer.holdEndHint'))}
        scId="sequencer.pauseAtEnd"
        value={sequence.pauseAtEnd}
        onChange={pauseAtEnd => set({ pauseAtEnd })}
      />
      {/* It plays in its own scene alone (`createGameSequences`): without one, the box would do
          nothing until the scene row gives it one. */}
      <ToggleField
        label={t('sequencer.playOnStart')}
        hint={tipOf(
          t('sequencer.playOnStartHint'),
          sceneless ? t('sequencer.needs.scene') : undefined,
        )}
        disabled={sceneless}
        scId="sequencer.playOnStart"
        value={sequence.playOnStart}
        onChange={playOnStart => set({ playOnStart })}
      />
      <PropertyLine
        label={t('sequencer.scene')}
        root="div"
        hint={HINT_LEFT(t('sequencer.sceneHint'))}
        actions={
          level && !own ? (
            <ToolButton
              icon={mdiTargetAccount}
              label={t('sequencer.claimScene')}
              description={t('sequencer.claimSceneHint')}
              tooltip={TIP_LEFT}
              variant="row"
              onClick={() => set({ claimOpenScene: true })}
            />
          ) : undefined
        }
      >
        <div className="text-text min-w-0 flex-1 truncate">
          {own ? own.name : sequence.levelId ? t('sequencer.otherScene') : t('sequencer.noScene')}
        </div>
      </PropertyLine>
      <NumberField
        {...EDIT_GESTURE}
        label={t('animation.fps')}
        hint={HINT_LEFT(t('sequencer.fpsHint'))}
        scId="sequencer.fps"
        value={sequence.fps}
        min={MIN_FPS}
        max={MAX_FPS}
        step={1}
        onChange={fps => set({ fps: Math.round(fps) })}
      />
    </PropertySection>
  )
}
