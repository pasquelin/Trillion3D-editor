/**
 * The snaps of the handles, as AI Desktop Studio splits them (`shared/domain/snap.ts`): one
 * switch per snap rather than one for all, so a prop can turn in even steps while its position
 * stays free. The surface snap lays what is dragged on what is under it; the three others round
 * a drag by a step.
 *
 * `snapping` stays the master switch the View menu and `scene.snap` press; `snaps` says which of
 * the four it arms, and is what the master gives back when it is pressed again.
 */
export type StepKind = 'translate' | 'rotate' | 'scale'
export type SnapKind = 'surface' | StepKind

/** In the studio's order: what a drag lands ON, then the three it advances BY. */
export const SNAP_KINDS: readonly SnapKind[] = ['surface', 'translate', 'rotate', 'scale']

export type Snaps = Record<SnapKind, boolean>

/** Metres, degrees and a ratio — how coarse each stepped snap is. */
export type SnapSteps = Record<StepKind, number>

/** The studio's defaults (`DEFAULT_SETTINGS.three`). */
export const DEFAULT_SNAP_STEPS: SnapSteps = { translate: 0.5, rotate: 15, scale: 0.1 }

const EVERY_SNAP: Snaps = { surface: true, translate: true, rotate: true, scale: true }
const NO_SNAP: Snaps = { surface: false, translate: false, rotate: false, scale: false }

/** Metres, down to a millimetre. Every list holds a multiple of four: the menu lays them in rows of four. */
export const SNAP_TRANSLATE_STEPS: readonly number[] = [0.001, 0.01, 0.1, 0.25, 0.5, 1, 5, 10]

/** Degrees. The angles a set is laid out on, from a nudge to a quarter turn. */
export const SNAP_ROTATE_STEPS: readonly number[] = [1, 5, 10, 15, 30, 45, 60, 90]

/** Degrees, as 360 divided by a power of two: what spreading *n* objects round a circle needs. */
export const SNAP_ROTATE_DIVISIONS: readonly number[] = [2.812, 5.625, 11.25, 22.5]

/** Ratios, largest first. */
export const SNAP_SCALE_RATIOS: readonly number[] = [
  1, 0.5, 0.25, 0.125, 0.1, 0.0625, 0.03125, 0.015625,
]

/** Metres per second. Rungs inside `FLY_SPEED`, which the slider covers between. */
export const FLY_SPEEDS: readonly number[] = [0.5, 1, 2, 4, 8, 12, 16, 20, 50, 75, 100, 200]

export type SnapState = { snapping: boolean; snaps: Snaps }

/** Whether one snap acts on a drag now. */
export const snapArmed = (state: SnapState, kind: SnapKind): boolean =>
  state.snapping && state.snaps[kind]

/**
 * The master switch. Off keeps which snaps were on, so the next press gives exactly them back;
 * nothing to give back turns all four on.
 */
export function masterSnap(state: SnapState, on: boolean): SnapState {
  if (!on) return { snapping: false, snaps: state.snaps }
  return {
    snapping: true,
    snaps: SNAP_KINDS.some(kind => state.snaps[kind]) ? state.snaps : EVERY_SNAP,
  }
}

/**
 * One snap's own switch. Turned on while the master is off, it is the ONLY one on — the master
 * being off means nothing snaps, and the others must not wake with it.
 */
export function kindSnap(state: SnapState, kind: SnapKind, on: boolean): SnapState {
  if (on) {
    const snaps = state.snapping ? state.snaps : NO_SNAP
    return { snapping: true, snaps: { ...snaps, [kind]: true } }
  }
  const snaps = { ...state.snaps, [kind]: false }
  return { snapping: state.snapping && SNAP_KINDS.some(one => snaps[one]), snaps }
}

/** What the handles advance by: only the armed snaps, the angle in radians. */
export function gizmoSnap(
  state: SnapState,
  steps: SnapSteps,
): { translate?: number; rotate?: number; scale?: number } {
  return {
    ...(snapArmed(state, 'translate') ? { translate: steps.translate } : {}),
    ...(snapArmed(state, 'rotate') ? { rotate: (steps.rotate * Math.PI) / 180 } : {}),
    ...(snapArmed(state, 'scale') ? { scale: steps.scale } : {}),
  }
}
