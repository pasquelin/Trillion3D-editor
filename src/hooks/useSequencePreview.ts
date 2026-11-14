import { useEffect, useMemo } from 'react'
import { cachedOn } from '@/engines/core/cachedOn'
import type { BorrowedViewport } from '@/engine/viewport'
import { createSequencePreview, type SequencePreview } from '@/features/sequencer/sequencePreview'
import type { Sequence } from '@/model/sequence'
import { useComposedSequence } from './useComposedSequence'
import { useEditorStore } from '@/stores/editor'
import { documentIn, SCENE_DOCUMENT, useLevelStore } from '@/stores/level'
import { setPlaying } from '@/features/sequencer/sequencePlayback'
import {
  patchSequencerView,
  sequencerViewOf,
  useSequencer,
  useSequencerView,
} from '@/stores/sequencer'
import { useSequenceViewOptions } from '@/stores/sequenceView'

/** One preview per view of a sequence's tab: it holds what was written. */
const previews = new WeakMap<BorrowedViewport, SequencePreview>()

const previewFor = (viewport: BorrowedViewport): SequencePreview =>
  cachedOn(previews, viewport, () => createSequencePreview(viewport))

/**
 * The sequence of a tab previewed in that tab's view of the scene (`viewport`): the frame under the
 * head, seen in every view of the scene's world, and the camera on air in this view alone when the
 * cuts are locked. Only on the scene it animates, never while the game plays; what it wrote goes
 * back to the scene file's values when it stops (the engine's sequence completes its tracks).
 */
export function useSequencePreview(
  viewport: BorrowedViewport,
  path: string,
  sequence: Sequence | null,
): void {
  // The scene's, whichever level document is edited: a model's tab in front edits its own.
  const level = useLevelStore(state => documentIn(state, SCENE_DOCUMENT)?.level ?? null)
  // The playhead of a scrub, a key or a click. While the engine's sequence plays, the playhead is
  // its own head handed to the store each frame: null then, so that the head moving does not run
  // this again every frame — only what the engine did not tell does.
  const scrub = useSequencerView(path, view =>
    view.playing && view.engineHead === view.playhead ? null : view.playhead,
  )
  const lockCuts = useSequenceViewOptions(options => options.lockCuts)
  const running = useSequencerView(path, view => view.playing)
  const loop = useSequencerView(path, view => view.loop)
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

  // The sequence Auto Key keys (`autoKey.ts`): this tab's, for as long as it previews.
  useEffect(() => {
    useSequencer.setState({ previewing: path })
    return () => {
      if (useSequencer.getState().previewing === path) useSequencer.setState({ previewing: null })
    }
  }, [path])

  useEffect(() => {
    // The scene it animates is the open one; a sequence of no scene (sounds and events alone) is
    // previewed on whichever is open. One of another scene is refused by `levelSequence.play`.
    const levelId = composed?.sequence.levelId
    const scene = level && (levelId === null || levelId === level.id) ? level : null
    if (!scene || !composed || playing) {
      // The engine's sequence moves the head: with nothing to play it on, the head stays. A view
      // that never previewed has nothing to end: none is made just to end it.
      previews.get(viewport)?.end()
      if (running) setPlaying(path, false)
      return
    }
    previewFor(viewport).show({
      composed,
      time: sequencerViewOf(path).playhead,
      level: scene,
      lockCuts,
      loop,
      playing: running,
      fromEngine: scrub === null,
      ...tell,
    })
  }, [viewport, path, playing, composed, level, scrub, lockCuts, loop, running, tell])

  // The preview goes with the sequence it showed: what was written goes back.
  useEffect(() => () => previews.get(viewport)?.end(), [viewport, path])

  // And with its view, while that still stands — closed before React lets go of this, as its tab
  // goes: what was written goes back, and the scene's world, which stays, would call it each frame.
  useEffect(() => {
    const letGo = () => {
      const preview = previews.get(viewport)
      previews.delete(viewport)
      preview?.end()
      preview?.dispose()
    }
    const off = viewport.onClose(letGo)
    return () => {
      off()
      letGo()
    }
  }, [viewport])
}
