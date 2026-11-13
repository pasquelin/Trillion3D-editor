import { useEffect, useMemo, useSyncExternalStore } from 'react'
import { cachedOn } from '@/engines/core/cachedOn'
import type { Viewport } from '@/engine/viewport'
import { currentViewport, watchViewport } from '@/engine/viewportRegistry'
import { useFrontPath } from '@/features/shell/documents'
import { createSequencePreview, type SequencePreview } from '@/features/sequencer/sequencePreview'
import type { Sequence } from '@/model/sequence'
import { useComposedSequence } from './useComposedSequence'
import { useEditorStore } from '@/stores/editor'
import { useLevelStore } from '@/stores/level'
import { setPlaying } from '@/features/sequencer/sequencePlayback'
import {
  patchSequencerView,
  sequencerViewOf,
  useSequencer,
  useSequencerView,
} from '@/stores/sequencer'

/** One preview per viewport, whichever sequence the Sequencer shows: it holds what was written. */
const previews = new WeakMap<Viewport, SequencePreview>()

const previewFor = (viewport: Viewport): SequencePreview =>
  cachedOn(previews, viewport, () => createSequencePreview(viewport))

/**
 * The open sequence previewed in the level's viewport while the Sequencer shows it: the frame
 * under the head, the camera on air when the cuts are locked. Only the sequence last in front
 * previews, only on the scene it animates, never while the game plays; what it wrote goes back to
 * the scene file's values when it stops (the engine's sequence completes its tracks).
 */
export function useSequencePreview(path: string, sequence: Sequence | null): void {
  const viewport = useSyncExternalStore(watchViewport, currentViewport)
  const level = useLevelStore(state => state.level)
  // The playhead of a scrub, a key or a click. While the engine's sequence plays, the playhead is
  // its own head handed to the store each frame: null then, so that the head moving does not run
  // this again every frame — only what the engine did not tell does.
  const scrub = useSequencerView(path, view =>
    view.playing && view.engineHead === view.playhead ? null : view.playhead,
  )
  const lockCuts = useSequencerView(path, view => view.lockCuts)
  const running = useSequencerView(path, view => view.playing)
  const owner = useSequencer(state => state.previewing)
  const front = useFrontPath('levelSequence') === path
  const playing = useEditorStore(state => state.play === 'playing')
  const composed = useComposedSequence(path, sequence)
  // What the preview tells the transport: the same functions for as long as it is shown.
  const tell = useMemo(
    () => ({
      // Nothing plays: playback stops as it does on Stop, and the error stands in the log.
      onFailed: () => setPlaying(path, false),
      onHead: (time: number) => patchSequencerView(path, { playhead: time, engineHead: time }),
      onEnd: (time: number) => {
        patchSequencerView(path, { playhead: time, engineHead: time })
        setPlaying(path, false)
      },
    }),
    [path],
  )

  // In front, it takes the viewport; mounted first with none previewing, too.
  useEffect(() => {
    const { previewing } = useSequencer.getState()
    if (front || previewing === null) useSequencer.setState({ previewing: path })
  }, [front, path])

  useEffect(() => {
    // The scene it animates is the open one; a sequence of no scene (sounds and events alone) is
    // previewed on whichever is open. One of another scene is refused by `levelSequence.play`.
    const levelId = composed?.sequence.levelId
    const scene = level && (levelId === null || levelId === level.id) ? level : null
    if (!viewport || owner !== path || !scene || !composed || playing) {
      // The engine's sequence moves the head: with nothing to play it on, the head stays.
      if (viewport && owner === path) previewFor(viewport).end()
      if (running) setPlaying(path, false)
      return
    }
    const preview = previewFor(viewport)
    preview.show({
      composed,
      time: sequencerViewOf(path).playhead,
      level: scene,
      lockCuts,
      playing: running,
      fromEngine: scrub === null,
      ...tell,
    })
  }, [viewport, owner, path, playing, composed, level, scrub, lockCuts, running, tell])

  useEffect(
    () => () => {
      if (useSequencer.getState().previewing !== path) return
      useSequencer.setState({ previewing: null })
      const viewport = currentViewport()
      // A viewport that never previewed has nothing to end: none is made just to end it.
      if (viewport) previews.get(viewport)?.end()
    },
    [path],
  )
}
