import { mdiPause, mdiPlay, mdiSkipNext, mdiSkipPrevious } from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { tipOf } from '@/components/fieldDisabled'
import { SliderField } from '@/components/SliderField'
import { ToolButton } from '@/components/ToolButton'
import { act } from '@/core/actions/registry'
import { needSentence } from '@/features/details/fieldNeeds'
import { TIP_BOTTOM } from '@/helpers/tooltip'
import { usePreviewState } from '../characterDocs'
import { previewWaitsOn } from '../characterNeeds'

/** Seconds: fine enough to land on a pose. */
const SCRUB_STEP = 0.01

/**
 * ADS's `CharacterMotionPickerPreview`: back to the start, play or stop, the end, the position of
 * the motion chosen, reading where it stands a few times a second.
 */
export function CharacterTransport({ path }: { path: string }) {
  const { t } = useTranslation()
  const state = usePreviewState(path)
  const control = (input: Record<string, unknown>) =>
    act('character.transport', { model: path, ...input })
  const end = Math.max(0, state.duration - SCRUB_STEP)
  const waiting = previewWaitsOn(true, state.duration)
  const blocked = waiting && needSentence(t, waiting, null)
  const still = { tooltip: TIP_BOTTOM, description: blocked || undefined, disabled: !!blocked }
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <ToolButton
          {...still}
          icon={mdiSkipPrevious}
          label={t('inspector.animationRestart')}
          onClick={() => control({ play: true, at: 0 })}
        />
        <ToolButton
          {...still}
          icon={state.playing ? mdiPause : mdiPlay}
          label={t(state.playing ? 'inspector.animationPause' : 'inspector.animationPlay')}
          active={state.playing}
          onClick={() => control({ play: !state.playing })}
        />
        <ToolButton
          {...still}
          icon={mdiSkipNext}
          label={t('inspector.animationToEnd')}
          onClick={() => control({ play: false, at: end })}
        />
      </div>
      <SliderField
        label={t('inspector.animationPosition')}
        hint={tipOf(t('character.document.positionHint'), blocked)}
        disabled={!!blocked}
        scId="character.position"
        min={0}
        // A rail of no length has nowhere to put its handle: a step of one stands in while it waits.
        max={Math.max(end, SCRUB_STEP)}
        step={SCRUB_STEP}
        value={Math.min(state.at, end)}
        onChange={at => control({ play: false, at })}
      />
    </div>
  )
}
