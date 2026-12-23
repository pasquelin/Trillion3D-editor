import type { WorldLayersSync } from '@/runtime/terrainSync'
import { createDocumentViews } from './documentViews'

/**
 * The terrains and scatters of the document edited, for what must reach them outside the store: the
 * ground brush shows its weights live before the stroke saves them.
 */
type TerrainView = { layers: WorldLayersSync }

const views = createDocumentViews<TerrainView>()

/** Holds a document's terrain view; what it answers lets it go. */
export const holdTerrainView = views.hold

export const currentTerrainView = views.edited
