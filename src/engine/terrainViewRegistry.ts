import type { WorldLayersSync } from '@/runtime/terrainSync'

/**
 * The editor viewport's terrains and scatters, for what must reach them outside the store: the
 * ground brush shows its weights live before the stroke saves them.
 */
export type TerrainView = { layers: WorldLayersSync }

let current: TerrainView | null = null

export const currentTerrainView = (): TerrainView | null => current

export function setCurrentTerrainView(view: TerrainView | null): void {
  current = view
}
