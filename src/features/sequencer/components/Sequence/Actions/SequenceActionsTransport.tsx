import { mdiRepeat } from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { ToolButton } from '@/components/ToolButton'
import { act } from '@/core/actions/registry'
import { TIP_BOTTOM } from '@/helpers/tooltip'
import { useSequencerView } from '@/stores/sequencer'
import { TimelineTransport } from '../../../../timeline/components/Timeline/TimelineTransport'

/**
 * Back to the start, play, the loop, the timecode — on its own: the head moves every frame of
 * play, and the tools beside it are not rendered again for it.
 */
export function SequenceActionsTransport({ path, fps }: { path: string; fps: number }) {
  const { t } = useTranslation()
  const playing = useSequencerView(path, view => view.playing)
  const playhead = useSequencerView(path, view => view.playhead)
  const loop = useSequencerView(path, view => view.loop)

  return (
    <TimelineTransport
      playing={playing}
      time={playhead}
      fps={fps}
      onRewind={() => act('levelSequence.seek', { path, to: 'start' })}
      onToggle={() => act('levelSequence.play', { path })}
    >
      <ToolButton
        icon={mdiRepeat}
        label={t('sequencer.loopPreview')}
        description={t('sequencer.loopPreviewHint')}
        tooltip={TIP_BOTTOM}
        variant="header"
        active={loop}
        onClick={() => act('levelSequence.loopPreview', { path })}
      />
    </TimelineTransport>
  )
}
