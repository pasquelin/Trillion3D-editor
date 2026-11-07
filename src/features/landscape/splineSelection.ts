import { create } from 'zustand'

/**
 * The landscape spline and control point picked with the Spline tool: what the panel shows the
 * settings of, what Delete removes and what the next press on the terrain extends. Session state,
 * not part of the level.
 */
type SplineSelection = { splineId: string | null; point: number | null }

export const useSplineSelection = create<SplineSelection>(() => ({ splineId: null, point: null }))

export function selectSpline(splineId: string | null, point: number | null = null): void {
  useSplineSelection.setState({ splineId, point: splineId ? point : null })
}
