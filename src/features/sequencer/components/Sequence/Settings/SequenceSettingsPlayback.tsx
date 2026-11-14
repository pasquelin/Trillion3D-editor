import { mdiTargetAccount } from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { frameDuration, usToSeconds } from '@shared/domain/time'
import { NumberField } from '@/components/NumberField'
import { PropertyLine } from '@/components/PropertyLine'
import { PropertySection } from '@/components/PropertySection'
import { ToolButton } from '@/components/ToolButton'
import { act } from '@/core/actions/registry'
import { HINT_LEFT, TIP_LEFT } from '@/helpers/tooltip'
import { MAX_FPS, MIN_FPS, type Sequence } from '@/model/sequence'
import { useLevelStore } from '@/stores/level'
import { EDIT_GESTURE } from '@/core/gesture'
import { TIME_STEP } from './SequenceTimeFields'

/**
 * The playback range, the scene it animates and its display rate — saved with the sequence. How it
 * plays in a game (when, looping, how fast) is the Sequence Player's that plays it, in Details.
 */
export function SequenceSettingsPlayback({ path, sequence }: { path: string; sequence: Sequence }) {
  const { t } = useTranslation()
  const level = useLevelStore(state => state.level)
  const own = level && level.id === sequence.levelId ? level : null
  const set = (change: Record<string, unknown>) =>
    act('levelSequence.settings', { path, ...change })
  // The range ends after it starts (`Sequence`), by a frame at least (`levelSequence.rangeToPlayhead`).
  const frame = usToSeconds(frameDuration(sequence.fps))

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
