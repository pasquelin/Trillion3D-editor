import type { EditorMode } from '@/stores/editor'

/** What the snap bar's controls are read against. */
export type SnapBarFacts = {
  playing: boolean
  mode: EditorMode
  gizmoMode: string
  /** The main view draws through the flat eye (`viewIsFlat`). */
  flat: boolean
}

/** The key of the sentence each control waits on, null for one that acts. */
type SnapBarWaits = {
  /** The editor mode and the lens. */
  bar: string | null
  speed: string | null
  surface: string | null
  /** The grid, angle and scale snaps. */
  step: string | null
}

const STOP_GAME = 'snapBar.needs.stopGame'

/**
 * Whether the main view draws through the flat eye: `mainProjection.ts` hands it over only while
 * the view is alone on screen, the quad layout keeping the perspective eye.
 */
export const viewIsFlat = (state: { projection: string; quad: boolean }): boolean =>
  state.projection === 'orthographic' && !state.quad

/**
 * What each control waits on, from the code that reads it:
 * - a game covers the viewport and the editor's world stops answering (`navigation.ts`, `useViewport.ts`);
 * - nothing flies through the flat eye (`navigation.ts`, `playing`);
 * - the surface snap is read under Move alone (`viewport.ts`, `surfaceArmed`);
 * - the steps are read by the handles, which Select has none of (`gizmoTarget.ts`), but in a brush
 *   mode: a paste or a foliage selection stands on its own handles there (`brushHandles.ts`).
 */
export function snapBarWaits({ playing, mode, gizmoMode, flat }: SnapBarFacts): SnapBarWaits {
  if (playing) return { bar: STOP_GAME, speed: STOP_GAME, surface: STOP_GAME, step: STOP_GAME }
  return {
    bar: null,
    speed: flat ? 'snapBar.needs.perspective' : null,
    surface: gizmoMode === 'translate' ? null : 'snapBar.needs.moveTool',
    step: mode === 'select' && gizmoMode === 'select' ? 'snapBar.needs.handleTool' : null,
  }
}
