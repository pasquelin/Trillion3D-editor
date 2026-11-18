import { useEffect, useMemo } from 'react'
import { cachedOn } from '@/engines/core/cachedOn'
import type { Viewport } from '@/engine/viewport'
import {
  createSequencePreview,
  type SequencePreview,
} from '@/features/sequenceEditor/sequencePreview'
import { actedScene } from '@/features/sequenceEditor/workingScene'
import type { Level } from '@/model/level'
import type { Sequence } from '@/model/sequence'
import { useComposedSequence } from './useComposedSequence'
import { useEditorStore } from '@/stores/editor'
import { useLevelStore } from '@/stores/level'
import { setPlaying } from '@/features/sequenceEditor/sequencePlayback'
import {
  patchSequenceEditorView,
  sequenceEditorViewOf,
  useSequenceEditor,
  useSequenceEditorView,
} from '@/stores/sequenceEditor'
import { useSequenceViewOptions } from '@/stores/sequenceView'

/** One preview per view of a sequence's tab: it holds what was written. */
const previews = new WeakMap<Viewport, SequencePreview>()

const previewFor = (viewport: Viewport): SequencePreview =>
  cachedOn(previews, viewport, () => createSequencePreview(viewport))

/**
 * The sequence of a tab previewed in that tab's view (`viewport`): the frame under the head, and
 * the camera on air in this view alone when the cuts are locked. On the open scene's world —
 * seen in every view of it —, or on a `stage` of the sequence's own, which draws `stage`: a binding
 * whose actor is not in the world shown plays nothing, the rest plays. Never while the game plays;
 * what it wrote goes back to the scene file's values when it stops (the engine's sequence
 * completes its tracks).
 */
export function useSequencePreview(
  viewport: Viewport,
  path: string,
  sequence: Sequence | null,
  stage: Level | null,
): void {
  // The scene the sequence acts on, whichever level document is edited: a model's tab in front
  // edits its own.
  const levelId = sequence?.levelId ?? null
  const scene = useLevelStore(state => (stage ? null : (actedScene(levelId, state)?.level ?? null)))
  const level = stage ?? scene
  // The playhead of a scrub, a key or a click. While the engine's sequence plays, the playhead is
  // its own head handed to the store each frame: null then, so that the head moving does not run
  // this again every frame — only what the engine did not tell does.
  const scrub = useSequenceEditorView(path, view =>
    view.playing && view.engineHead === view.playhead ? null : view.playhead,
  )
  const lockCuts = useSequenceViewOptions(options => options.lockCuts)
  const running = useSequenceEditorView(path, view => view.playing)
  const loop = useSequenceEditorView(path, view => view.loop)
  const playing = useEditorStore(state => state.play === 'playing')
  const composed = useComposedSequence(path, sequence)
  // What the preview tells the transport: the same functions for as long as it is shown.
  const tell = useMemo(
    () => ({
      // Nothing plays: playback stops as it does on Stop, and the error stands in the log.
      onFailed: () => setPlaying(path, false),
      onHead: (time: number) => patchSequenceEditorView(path, { playhead: time, engineHead: time }),
      onEnd: (time: number) => {
        patchSequenceEditorView(path, { playhead: time, engineHead: time })
        setPlaying(path, false)
      },
    }),
    [path],
  )

  // The sequence Auto Key keys (`autoKey.ts`): this tab's, for as long as it previews.
  useEffect(() => {
    useSequenceEditor.setState({ previewing: path })
    return () => {
      if (useSequenceEditor.getState().previewing === path)
        useSequenceEditor.setState({ previewing: null })
    }
  }, [path])

  useEffect(() => {
    if (!level || !composed || playing) {
      // The engine's sequence moves the head: with nothing to play it on, the head stays. A view
      // that never previewed has nothing to end: none is made just to end it.
      previews.get(viewport)?.end()
      if (running) setPlaying(path, false)
      return
    }
    previewFor(viewport).show({
      composed,
      time: sequenceEditorViewOf(path).playhead,
      level,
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
  // goes: what was written goes back, and the world, which may stay, would call it each frame.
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
