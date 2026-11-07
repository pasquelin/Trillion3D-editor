import { act } from '@/core/actions/registry'
import { useSequencerView } from '@/stores/sequencer'
import { TimelineTransport } from '../../../../timeline/components/Timeline/TimelineTransport'

/**
 * Back to the start, play, the timecode — on its own: the head moves every frame of play, and the
 * tools beside it are not rendered again for it.
 */
export function SequenceActionsTransport({ path, fps }: { path: string; fps: number }) {
  const playing = useSequencerView(path, view => view.playing)
  const playhead = useSequencerView(path, view => view.playhead)

  return (
    <TimelineTransport
      playing={playing}
      time={playhead}
      fps={fps}
      onRewind={() => act('levelSequence.seek', { path, to: 'start' })}
      onToggle={() => act('levelSequence.play', { path })}
    />
  )
}
