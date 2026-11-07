import type { ViewSide } from '@shared/domain/command'

/**
 * What one view of a quad layout shows: a side, or a camera free to turn — AI Desktop Studio's
 * `engines/scene/sceneView.ts`, the part that names the panes.
 *
 * `free` is the only one that orbits — an axis view exists precisely because it does NOT turn,
 * and a top view one drag away from being an almost-top view answers no question at all. Panning
 * and zooming stay: those move where one looks from, never the direction.
 */
/** A pane locked onto a camera of the scene: it draws what that camera films, and orbits IT. */
type CameraView = { kind: 'camera'; nodeId: string }

export type PaneView = 'free' | ViewSide | CameraView

/** ADS's `VIEW_DIRECTIONS`, in its order: what a pane's menu lists under the free view. */
const VIEW_DIRECTIONS: readonly ViewSide[] = ['front', 'back', 'left', 'right', 'top', 'bottom']

/** The views that need nothing of the scene. A camera view names a node, so it is not one. */
export const PANE_VIEWS: readonly ('free' | ViewSide)[] = ['free', ...VIEW_DIRECTIONS]

export function isCameraView(view: unknown): view is CameraView {
  if (typeof view !== 'object' || view === null) return false
  return 'kind' in view && view.kind === 'camera' && 'nodeId' in view
}

/**
 * What the four views open on: the one being flown, then the three sides a modelling package
 * shows around it. Every one of them can be changed afterwards — two perspectives and two sides
 * is a layout the user is entitled to.
 */
export const DEFAULT_PANE_VIEWS: readonly PaneView[] = ['free', 'top', 'front', 'left']

/** How far a side view stands from what it looks at: well outside any level, since an
 *  orthographic view sees the same whatever its distance (ADS's `SIDE_VIEW_DISTANCE`). */
export const SIDE_VIEW_DISTANCE = 50

/** What a side view takes in when the level is empty, and the floor under a tiny one. */
const SIDE_VIEW_HEIGHT = 6

/** Room around what the side views frame, so nothing sits flush against the edge. */
const SIDE_VIEW_MARGIN = 1.4

/**
 * How tall the side views have to see to hold what the level holds, with room around it — ADS's
 * `sceneHeight`. The bounds of the actors rather than a constant: a character is two metres tall
 * and a set is fifty, and one frustum for both shows one as a dot and the other as a corner.
 */
export function sideViewHeight(size: { x: number; y: number; z: number } | null): number {
  if (!size) return SIDE_VIEW_HEIGHT
  return Math.max(size.x, size.y, size.z, SIDE_VIEW_HEIGHT * 0.25) * SIDE_VIEW_MARGIN
}
