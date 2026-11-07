import { useEffect, useSyncExternalStore } from 'react'
import { cachedOn } from '@/engines/core/cachedOn'
import type { Viewport } from '@/engine/viewport'
import { currentViewport, watchViewport } from '@/engine/viewportRegistry'
import { useFrontPath } from '@/features/shell/documents'
import { createSequencePreview, type SequencePreview } from '@/features/sequencer/sequencePreview'
import type { Sequence } from '@/model/sequence'
import { useComposedSequence } from './useComposedSequence'
import { useEditorStore } from '@/stores/editor'
import { useLevelStore } from '@/stores/level'
import { useSequencer, useSequencerView } from '@/stores/sequencer'

/** One preview per viewport, whichever sequence tab drives it: it holds what was written. */
const previews = new WeakMap<Viewport, SequencePreview>()

const previewFor = (viewport: Viewport): SequencePreview =>
  cachedOn(previews, viewport, () => createSequencePreview(viewport))

/**
 * The open sequence previewed in the level's viewport while its tab lives: the frame under the
 * head, the camera on air when the cuts are locked. Only the sequence last in front previews,
 * only on the scene it animates, never while the game plays; what it wrote goes back to the
 * scene file's values when it stops.
 */
export function useSequencePreview(path: string, sequence: Sequence | null): void {
  const viewport = useSyncExternalStore(watchViewport, currentViewport)
  const level = useLevelStore(state => state.level)
  const playhead = useSequencerView(path, view => view.playhead)
  const lockCuts = useSequencerView(path, view => view.lockCuts)
  const running = useSequencerView(path, view => view.playing)
  const owner = useSequencer(state => state.previewing)
  const front = useFrontPath('levelSequence') === path
  const playing = useEditorStore(state => state.play === 'playing')
  const composed = useComposedSequence(path, sequence)

  // In front, it takes the viewport; mounted first with none previewing, too.
  useEffect(() => {
    const { previewing } = useSequencer.getState()
    if (front || previewing === null) useSequencer.setState({ previewing: path })
  }, [front, path])

  useEffect(() => {
    if (!viewport || owner !== path) return
    const preview = previewFor(viewport)
    const scene = level && composed?.sequence.levelId === level.id ? level : null
    if (!scene || !composed || playing) return preview.end(level)
    preview.show({ composed, time: playhead, level: scene, lockCuts, playing: running })
  }, [viewport, owner, path, playing, composed, level, playhead, lockCuts, running])

  useEffect(
    () => () => {
      if (useSequencer.getState().previewing !== path) return
      useSequencer.setState({ previewing: null })
      const viewport = currentViewport()
      // A viewport that never previewed has nothing to end: none is made just to end it.
      if (viewport) previews.get(viewport)?.end(useLevelStore.getState().level)
    },
    [path],
  )
}
