import { mdiRepeat } from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { ToolButton } from '@/components/ToolButton'
import { act } from '@/core/actions/registry'
import { TIP_BOTTOM } from '@/helpers/tooltip'
import { useSequenceEditorView } from '@/stores/sequenceEditor'
import { TimelineTransport } from '../../../../timeline/components/Timeline/TimelineTransport'

/**
 * Back to the start, play, the loop, the timecode — on its own: the head moves every frame of
 * play, and the tools beside it are not rendered again for it.
 */
export function SequenceActionsTransport({ path, fps }: { path: string; fps: number }) {
  const { t } = useTranslation()
  const playing = useSequenceEditorView(path, view => view.playing)
  const playhead = useSequenceEditorView(path, view => view.playhead)
  const loop = useSequenceEditorView(path, view => view.loop)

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
        label={t('sequenceEditor.loopPreview')}
        description={t('sequenceEditor.loopPreviewHint')}
        tooltip={TIP_BOTTOM}
        variant="header"
        active={loop}
        onClick={() => act('levelSequence.loopPreview', { path })}
      />
    </TimelineTransport>
  )
}
