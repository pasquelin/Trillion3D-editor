import { useTranslation } from 'react-i18next'
import { SCENES } from '@shared/domain/asset'
import { frameDuration, usToSeconds } from '@shared/domain/time'
import { AssetField } from '@/components/AssetField/AssetField'
import { NumberField } from '@/components/NumberField'
import { PropertySection } from '@/components/PropertySection'
import { act } from '@/core/actions/registry'
import { HINT_LEFT } from '@/helpers/tooltip'
import { MAX_FPS, MIN_FPS, type Sequence } from '@/model/sequence'
import { EDIT_GESTURE } from '@/core/gesture'
import { useWorkingScene } from '../../../workingScene'
import { TIME_STEP } from './SequenceTimeFields'

/**
 * The playback range, the scene it works with (its working scene) — any scene of the project, or
 * none — and its display rate, saved with the sequence. How it plays in a game (when, looping, how
 * fast) is the Sequence Player's that plays it, in Details.
 */
export function SequenceSettingsPlayback({ path, sequence }: { path: string; sequence: Sequence }) {
  const { t } = useTranslation()
  const scene = useWorkingScene(sequence.levelId)
  const set = (change: Record<string, unknown>) =>
    act('levelSequence.settings', { path, ...change })
  // The range ends after it starts (`Sequence`), by a frame at least (`levelSequence.rangeToPlayhead`).
  const frame = usToSeconds(frameDuration(sequence.fps))

  return (
    <PropertySection title={t('sequenceEditor.playback')} scId="sequenceEditor.playback">
      <NumberField
        {...EDIT_GESTURE}
        label={t('sequenceEditor.start')}
        hint={HINT_LEFT(t('sequenceEditor.startHint'))}
        scId="sequenceEditor.start"
        value={usToSeconds(sequence.start)}
        min={0}
        max={usToSeconds(sequence.end) - frame}
        step={TIME_STEP}
        onChange={start => set({ start })}
      />
      <NumberField
        {...EDIT_GESTURE}
        label={t('sequenceEditor.end')}
        hint={HINT_LEFT(t('sequenceEditor.endHint'))}
        scId="sequenceEditor.end"
        value={usToSeconds(sequence.end)}
        min={usToSeconds(sequence.start) + frame}
        step={TIME_STEP}
        onChange={end => set({ end })}
      />
      <AssetField
        label={t('sequenceEditor.scene')}
        value={scene.link === 'none' ? null : scene.path}
        accepts={SCENES}
        emptyLabel={t('sequenceEditor.noScene')}
        // Linked to the scene open before it has a file: named as it is. To a scene not open:
        // looked for among the project's, or held by none any more.
        unnamedLabel={
          scene.link === 'open'
            ? scene.name
            : scene.link === 'none'
              ? undefined
              : scene.looking
                ? t('sequenceEditor.sceneLooking')
                : t('sequenceEditor.sceneMissing')
        }
        hint={HINT_LEFT(t('sequenceEditor.sceneHint'))}
        scId="sequenceEditor.scene"
        onChange={linked => act('levelSequence.link', { path, scene: linked })}
      />
      <NumberField
        {...EDIT_GESTURE}
        label={t('animation.fps')}
        hint={HINT_LEFT(t('sequenceEditor.fpsHint'))}
        scId="sequenceEditor.fps"
        value={sequence.fps}
        min={MIN_FPS}
        max={MAX_FPS}
        step={1}
        onChange={fps => set({ fps: Math.round(fps) })}
      />
    </PropertySection>
  )
}
