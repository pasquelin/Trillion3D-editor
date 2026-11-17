import { create } from 'zustand'
import type { Us } from '@shared/domain/time'
import type { CurveView } from '@/engines/timeline/sequenceCurvePainter'
import type { Viewport } from '@/engines/timeline/timelineGeometry'
import { DEFAULT_VIEWPORT } from '@/engines/timeline/viewport'

/**
 * How each Level Sequence is being LOOKED at: where the head stands, whether it plays, the band's
 * zoom and scroll, what is picked, which rows are open. Not the document: none of it is saved, and
 * ⌘Z never gives a scrub back — the reason ADS keeps a scene's playhead out of the scene
 * (`AnimationTimeline`). How its tab's view looks at the scene is that view's (`sequenceView.ts`).
 */
type SequenceEditorView = {
  playhead: Us
  playing: boolean
  /** The transport's loop: the preview goes round its playback range (the game's: its player's). */
  loop: boolean
  viewport: Viewport
  /** Picked keys (`<trackId>@<time>`), cuts, events, sounds, sub-sequences and animation sections (`cut:<id>`…). */
  selected: readonly string[]
  /**
   * The actor of its own picked — a spawnable, in the Outliner or its tab's view —, whose fields
   * Details edits (`levelSequence.selectSpawn`); null for none.
   */
  spawnPicked: string | null
  /** The bindings whose tracks are shown under them. */
  expanded: readonly string[]
  /** The curve editor in the band's place, on the track of the key picked. */
  curves: boolean
  /** How the curve editor lays the channels out: one scale, a lane each, or each its own. */
  curveView: CurveView
  /** Auto Key: an edit of a bound actor in the scene keys it at the head instead. */
  autoKey: boolean
  /**
   * The head the engine's sequence player last told, written with `playhead` in one patch: a
   * playhead equal to it came from the engine, any other from a hand or an agent (a scrub).
   */
  engineHead: number | null
}

const NEW_VIEW: SequenceEditorView = {
  playhead: 0,
  playing: false,
  loop: false,
  viewport: DEFAULT_VIEWPORT,
  selected: [],
  spawnPicked: null,
  expanded: [],
  curves: false,
  curveView: 'absolute',
  autoKey: false,
  engineHead: null,
}

type SequenceEditorState = {
  views: Record<string, SequenceEditorView>
  /** The sequence a tab's view previews, which Auto Key keys (`autoKey.ts`). */
  previewing: string | null
  patch: (path: string, change: Partial<SequenceEditorView>) => void
}

export const useSequenceEditor = create<SequenceEditorState>()(set => ({
  views: {},
  previewing: null,
  patch: (path, change) =>
    set(state => {
      const view = state.views[path] ?? NEW_VIEW
      const changed = Object.entries(change).some(
        // `as`: `Object.entries` widens the keys of `Partial<SequenceEditorView>` to string.
        ([key, value]) => view[key as keyof SequenceEditorView] !== value,
      )
      return changed ? { views: { ...state.views, [path]: { ...view, ...change } } } : state
    }),
}))

export const sequenceEditorViewOf = (path: string): SequenceEditorView =>
  useSequenceEditor.getState().views[path] ?? NEW_VIEW

/** One part of a sequence's view, subscribed on its own: the head moving re-renders its readers only. */
export const useSequenceEditorView = <T>(path: string, pick: (view: SequenceEditorView) => T): T =>
  useSequenceEditor(state => pick(state.views[path] ?? NEW_VIEW))

export const patchSequenceEditorView = (path: string, change: Partial<SequenceEditorView>): void =>
  useSequenceEditor.getState().patch(path, change)
