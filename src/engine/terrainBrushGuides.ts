import type { GuideHandle, World } from 'trillion3d'
import { createFrameCoalesce } from '@/engines/core/frameCoalesce'
import type { ReliefLayer } from '@/model/world'
import { surfaceHeightAt } from '@/shared/domain/reliefRay'
import { GUIDE_TOOLS, litTool, useLandscapeStore } from '@/features/landscape/landscapeStore'
import { mirrorMiddle, useSculptSettings, type RampEnd } from '@/features/landscape/sculptSettings'
import {
  SPLINE_STRIDE,
  splineCurve,
  splineLength,
  type SplineNode,
} from '@/features/landscape/sculptSpline'
import { useSplineSelection } from '@/features/landscape/splineSelection'
import { useLevelStore } from '@/stores/level'
import { splinesOn } from '@/model/landscapeEdits'
import { layersOf } from '@/model/worldEdits'
import type { WorldLayersSync } from '@/runtime/terrainSync'
import { accentInk, createGuideSet, GUIDE_COLOR, pathSegments } from './viewAids'

/**
 * What is drawn over the terrain for the tools that act once: the Ramp's strip between its two
 * ends (its full width, and where the sides start to blend), the Spline's control points and its
 * road, and the Mirror's line. Drawn as guides laid on the surface, again whenever the tool,
 * its settings or the terrain change.
 */

/** Over the ground: a line sampled at its corners would dip under the triangles between them. */
const LIFT = 0.12
const STEPS = 64

type Corners = readonly (readonly [number, number])[]

/** A terrain's height under (x, z) as it is drawn now; `off` off it, or before its file is read. */
export function groundHeightOf(
  layers: WorldLayersSync,
  terrainId: string,
  off = 0,
): (x: number, z: number) => number {
  const surface = layers.terrain.surface(terrainId)
  return (x, z) => (surface ? surfaceHeightAt(surface, x, z) : null) ?? off
}

/** Numbers each object it is shown once: a guide's key names what it drew without a walk. */
function serials() {
  const known = new WeakMap<object, number>()
  let next = 0
  return (value: object): number => {
    const held = known.get(value)
    if (held !== undefined) return held
    known.set(value, ++next)
    return next
  }
}

export function createTerrainGuides(world: World, layers: WorldLayersSync) {
  const guides = createGuideSet(world)
  const frame = createFrameCoalesce()
  const serialOf = serials()
  /** What the last draw laid: `shown` reads it, `draw`'s build fills it. */
  let handles: GuideHandle[] = []
  /** The accent the lines are laid in, read once per draw. */
  let ink = accentInk()

  /** A polyline laid on the terrain, each side cut into `steps`. */
  const lay = (terrainId: string, corners: Corners, color: string, steps: number) => {
    const heightAt = groundHeightOf(layers, terrainId)
    const positions = pathSegments(
      corners,
      (x, z) => heightAt(x, z) + LIFT,
      () => steps,
    )
    handles.push(world.guides.lines({ positions, color, width: 1.5 }))
  }
  /** A polyline sampled `STEPS` times between each pair of corners. */
  const line = (terrainId: string, corners: Corners, color: string) =>
    lay(terrainId, corners, color, STEPS)
  /** A polyline already dense enough, laid on the terrain corner by corner. */
  const path = (terrainId: string, corners: Corners, color: string) =>
    lay(terrainId, corners, color, 1)

  /** A cross on each point a press laid. */
  const crosses = (terrainId: string, points: readonly RampEnd[], r: number) => {
    for (const end of points) {
      line(
        terrainId,
        [
          [end.x - r, end.z],
          [end.x + r, end.z],
        ],
        ink,
      )
      line(
        terrainId,
        [
          [end.x, end.z - r],
          [end.x, end.z + r],
        ],
        ink,
      )
    }
  }

  /**
   * A saved spline: its centre and its edges — where the road is at full strength, and where its
   * sides finish blending into the ground — and its control points as handles, the selected one
   * in the selection's colour.
   */
  const spline = (terrainId: string, points: readonly SplineNode[], selected: number | null) => {
    const heightAt = groundHeightOf(layers, terrainId)
    const dots: number[] = []
    const chosen: number[] = []
    for (const [index, point] of points.entries())
      (index === selected ? chosen : dots).push(
        point.x,
        Math.max(point.y, heightAt(point.x, point.z)) + LIFT,
        point.z,
      )
    if (dots.length) handles.push(world.guides.points({ positions: dots, color: ink, size: 9 }))
    if (chosen.length)
      handles.push(world.guides.points({ positions: chosen, color: GUIDE_COLOR.picked, size: 11 }))
    // A vertex every metre or so keeps the lines on the ground over its bumps, within the guides'
    // vertex ceiling however long the road.
    const curve = splineCurve(points, Math.min(Math.max(splineLength(points) / 1500, 1), 8))
    const count = curve.length / SPLINE_STRIDE
    if (count < 2) return
    const at = (i: number, offset: number) => curve[i * SPLINE_STRIDE + offset] ?? 0
    const edges: [(i: number) => number, string][] = [
      [() => 0, GUIDE_COLOR.soft],
      [i => at(i, 4), ink],
      [i => -at(i, 4), ink],
      [i => at(i, 4) + at(i, 5), GUIDE_COLOR.soft],
      [i => -at(i, 4) - at(i, 5), GUIDE_COLOR.soft],
    ]
    for (const [offsetAt, color] of edges) {
      const corners: [number, number][] = []
      for (let i = 0; i < count; i++) {
        const before = Math.max(i - 1, 0)
        const after = Math.min(i + 1, count - 1)
        const tx = at(after, 0) - at(before, 0)
        const tz = at(after, 1) - at(before, 1)
        const length = Math.hypot(tx, tz) || 1
        const offset = offsetAt(i)
        corners.push([at(i, 0) - (tz / length) * offset, at(i, 1) + (tx / length) * offset])
      }
      path(terrainId, corners, color)
    }
  }

  const ramp = (terrainId: string, ends: readonly RampEnd[]) => {
    const [from, to] = ends
    const { rampWidth, rampSideFalloff } = useSculptSettings.getState()
    crosses(terrainId, ends, Math.max(rampWidth / 8, 0.5))
    if (!from || !to) return
    const length = Math.hypot(to.x - from.x, to.z - from.z)
    if (length <= 0) return
    // The side of the axis, scaled to the outer half-width and to the core where the blend starts.
    const sx = -(to.z - from.z) / length
    const sz = (to.x - from.x) / length
    const half = rampWidth / 2
    for (const [offset, color] of [
      [half, ink],
      [-half, ink],
      [half * (1 - rampSideFalloff), GUIDE_COLOR.soft],
      [-half * (1 - rampSideFalloff), GUIDE_COLOR.soft],
    ] satisfies [number, string][])
      line(
        terrainId,
        [
          [from.x + sx * offset, from.z + sz * offset],
          [to.x + sx * offset, to.z + sz * offset],
        ],
        color,
      )
  }

  const mirror = (terrain: ReliefLayer, at: number, alongX: boolean) => {
    const { origin, size } = terrain
    const corners: [number, number][] = alongX
      ? [
          [at, origin.z],
          [at, origin.z + size.z],
        ]
      : [
          [origin.x, at],
          [origin.x + size.x, at],
        ]
    line(terrain.id, corners, ink)
  }

  const draw = () => {
    const tool = litTool(useLandscapeStore.getState())
    const armed = useLandscapeStore.getState().armedWorld
    const level = useLevelStore.getState().level
    const terrain =
      armed?.kind === 'relief' && level && tool && GUIDE_TOOLS.has(tool)
        ? layersOf(level).find(
            (layer): layer is ReliefLayer => layer.kind === 'relief' && layer.id === armed.id,
          )
        : undefined
    const settings = useSculptSettings.getState()
    const picked = useSplineSelection.getState()
    const splines = tool === 'spline' && level && terrain ? splinesOn(level, terrain.id) : []
    const mirrorAt =
      tool === 'mirror' && terrain
        ? (settings.mirrorPoint ?? mirrorMiddle(terrain, settings.mirrorOperation))
        : null
    ink = accentInk()
    // The terrain and each spline are new objects whenever an edit changed them: their serials
    // name the ground the guides were laid on, so an edit elsewhere in the level redraws nothing.
    const key = JSON.stringify([
      terrain ? [tool, serialOf(terrain), ink] : null,
      tool === 'ramp' ? [settings.rampEnds, settings.rampWidth, settings.rampSideFalloff] : null,
      splines.map(one => [serialOf(one), one.id === picked.splineId ? picked.point : null]),
      [mirrorAt, settings.mirrorOperation],
    ])
    guides.draw(key, () => {
      handles = []
      if (!terrain) return handles
      if (tool === 'ramp') ramp(terrain.id, settings.rampEnds)
      for (const one of splines)
        spline(terrain.id, one.points, one.id === picked.splineId ? picked.point : null)
      if (mirrorAt !== null) mirror(terrain, mirrorAt, settings.mirrorOperation.endsWith('X'))
      return handles
    })
  }

  /** Once a frame at most: a stroke changes the level on every pointer move. */
  const later = () => frame.schedule(null, draw)
  const shown = () => {
    const tool = litTool(useLandscapeStore.getState())
    return (tool !== null && GUIDE_TOOLS.has(tool)) || handles.length > 0
  }
  const stops = [
    useSculptSettings.subscribe(later),
    useLandscapeStore.subscribe(later),
    useSplineSelection.subscribe(later),
    useLevelStore.subscribe((state, previous) => {
      if (state.level !== previous.level && shown()) later()
    }),
  ]

  return {
    dispose() {
      for (const stop of stops) stop()
      frame.cancel()
      guides.dispose()
    },
  }
}
