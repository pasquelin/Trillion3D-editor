import { mdiHuman, mdiPause, mdiPlay, mdiSkipNext, mdiSkipPrevious } from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { GreyedGroup } from '@/components/GreyedGroup'
import { Separator } from '@/components/Separator'
import { Slider } from '@/components/Slider'
import { PANE_TOOLBAR_FOOT, TOOLBAR_LABEL } from '@/components/styles'
import { Toolbar } from '@/components/Toolbar/Toolbar'
import { ToolButton } from '@/components/ToolButton'
import { act } from '@/core/actions/registry'
import { needSentence } from '@/features/details/fieldNeeds'
import { formatDecimal } from '@/helpers/format'
import { HINT_TOP, TIP_TOP } from '@/helpers/tooltip'
import { useCharacterView, useMotionState } from '../characterDocs'
import { previewWaitsOn } from '../characterNeeds'

/** Seconds: fine enough to land on a pose. */
const SCRUB_STEP = 0.01

/**
 * ADS's `CharacterMotionPickerPreview`, as a bar along the foot of the view: back to the start,
 * play or stop, the end, the position of the motion chosen, and the rest pose.
 * Over the view rather than under it, so the view keeps its size; shown before any motion is
 * chosen, greyed, saying to choose one.
 */
export function CharacterTransport({ path }: { path: string }) {
  const { t, i18n } = useTranslation()
  const state = useMotionState(path)
  const chosen = useCharacterView(path).source !== null
  const control = (input: Record<string, unknown>) =>
    act('character.transport', { model: path, ...input })
  const end = Math.max(0, state.duration - SCRUB_STEP)
  const waiting = previewWaitsOn(chosen, state.duration)
  const blocked = (waiting && needSentence(t, waiting, null)) || null
  const still = { tooltip: TIP_TOP, description: blocked ?? undefined, disabled: !!blocked }
  const seconds = (value: number) => formatDecimal(value, i18n.language, { digits: 2, least: 2 })
  return (
    <Toolbar
      orientation="horizontal"
      label={t('character.document.transport')}
      className={PANE_TOOLBAR_FOOT}
      extras={
        <>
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
          <GreyedGroup reason={blocked} hint={HINT_TOP} className="flex items-center gap-2 px-1">
            <span className="flex items-center" {...HINT_TOP(t('character.document.positionHint'))}>
              <Slider
                scId="character.position"
                className="w-48"
                min={0}
                // A rail of no length has nowhere to put its handle: a step stands in while it waits.
                max={Math.max(end, SCRUB_STEP)}
                step={SCRUB_STEP}
                value={Math.min(state.at, end)}
                onChange={at => control({ play: false, at })}
              />
            </span>
            <span className={`${TOOLBAR_LABEL} tabular-nums`}>
              {t('character.document.time', {
                at: seconds(state.at),
                duration: seconds(state.duration),
              })}
            </span>
          </GreyedGroup>
          <Separator />
          <ToolButton
            icon={mdiHuman}
            label={t('character.document.restPose')}
            description={t('character.document.restPoseHint')}
            tooltip={TIP_TOP}
            disabled={!chosen}
            // Nothing looked at: the bones go back to the rest pose the document holds.
            onClick={() => act('character.preview', { model: path })}
          />
        </>
      }
    />
  )
}
