import type { GuideHandle, World } from 'trillion3d'
import { litTool, useLandscapeStore } from '@/features/landscape/landscapeStore'
import { useSculptSettings } from '@/features/landscape/sculptSettings'

/**
 * The Flatten tool's target preview (its « Preview grid »): a flat grid at the target height that
 * follows the brush, hidden where the ground stands above it, so where the flatten will cut and
 * fill reads before a stroke. With the eyedropper on, the grid stands at the height under the
 * pointer, the one a press picks.
 */

/** Lines of the grid along each side, and its side in brush radii (never under 8 m). */
const LINES = 16
const SIDE_IN_RADII = 4
const LEAST_SIDE = 8
const COLOR = '#57a773'

export function createFlattenPreview(world: World) {
  let grid: GuideHandle | null = null
  let drawnSide = 0
  let at: { x: number; y: number; z: number } | null = null

  const wanted = () => {
    const tool = litTool(useLandscapeStore.getState())
    const settings = useSculptSettings.getState()
    if (tool !== 'flatten') return false
    return settings.eyedropper || (settings.flattenUseTarget && settings.flattenShowPreview)
  }

  const hide = () => {
    grid?.remove()
    grid = null
    drawnSide = 0
    world.invalidate()
  }

  /** A grid centred on the origin at height 0, `side` metres a side: moved, never rebuilt. */
  const build = (side: number) => {
    grid?.remove()
    const half = side / 2
    const positions: number[] = []
    for (let line = 0; line <= LINES; line++) {
      const offset = -half + (line / LINES) * side
      positions.push(offset, 0, -half, offset, 0, half, -half, 0, offset, half, 0, offset)
    }
    grid = world.guides.lines({ positions, color: COLOR, width: 1 })
    drawnSide = side
  }

  const place = () => {
    if (!at || !wanted()) return hide()
    const settings = useSculptSettings.getState()
    const radius = useLandscapeStore.getState().sculptRadius
    const side = Math.max(radius * SIDE_IN_RADII, LEAST_SIDE)
    if (!grid || side !== drawnSide) build(side)
    const y = settings.eyedropper ? at.y : settings.flattenTarget
    // On whole grid steps, so the lines stay put in the world as the brush moves.
    const spacing = side / LINES
    const x = Math.round(at.x / spacing) * spacing
    const z = Math.round(at.z / spacing) * spacing
    grid?.setTransform([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1])
    world.invalidate()
  }

  const stops = [useSculptSettings.subscribe(place), useLandscapeStore.subscribe(place)]

  return {
    /** The pointer over the terrain, or off it. */
    follow(hit: { x: number; y: number; z: number } | null): void {
      at = hit
      place()
    },
    dispose() {
      for (const stop of stops) stop()
      hide()
    },
  }
}
