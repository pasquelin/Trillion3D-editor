import {
  mdiArrowCollapseDown,
  mdiAutoFix,
  mdiBlur,
  mdiBrush,
  mdiContentCopy,
  mdiDrawPen,
  mdiEraser,
  mdiFlipHorizontal,
  mdiFormatPaint,
  mdiGrain,
  mdiImageFilterHdr,
  mdiPineTree,
  mdiResize,
  mdiRoadVariant,
  mdiSelectionEllipse,
  mdiSlopeUphill,
  mdiTerrain,
  mdiTrayArrowDown,
  mdiWeatherPouring,
} from '@mdi/js'
import type { ToolbarItem } from '@/components/Toolbar/tools'
import type { ArmedWorld, LandscapeTool } from '@/features/landscape/landscapeStore'
import type { ReliefLayer, WorldLayer } from '@/model/world'
import { sculptEditOf } from '@/shared/domain/reliefStroke'

/**
 * The tool column in Landscape mode: the landscape tools in the studio's column, in place of
 * the transform tools. Each one is `terrain.setBrush { tool, active: true }`; what it acts on and
 * its settings are the Landscape panel's, which holds no tool button of its own.
 *
 * The Sculpt, Smooth and Flatten glyphs are the studio's (`WorldToolsBrushes.tsx`).
 */

/** A landscape tool: its id is the `terrain.setBrush` tool it arms. */
export type LandscapeColumnTool = ToolbarItem & { id: LandscapeTool }

export const LANDSCAPE_TOOLS: readonly LandscapeColumnTool[] = [
  // The tools that manage the landscape: their settings show in the panel until its button runs
  // them.
  {
    id: 'create',
    labelKey: 'sceneTools.newLandscape',
    descriptionKey: 'sceneTools.newLandscapeHint',
    icon: mdiTerrain,
    separatorBefore: true,
  },
  {
    id: 'import',
    labelKey: 'sceneTools.importHeightmap',
    descriptionKey: 'sceneTools.importHeightmapHint',
    icon: mdiTrayArrowDown,
  },
  {
    id: 'generate',
    labelKey: 'world.generateRelief',
    descriptionKey: 'sceneTools.generateReliefHint',
    icon: mdiAutoFix,
  },
  {
    id: 'resize',
    labelKey: 'world.resizeTool',
    descriptionKey: 'world.resizeToolHint',
    icon: mdiResize,
  },
  {
    id: 'spline',
    labelKey: 'world.splineTool',
    descriptionKey: 'world.splineToolHint',
    icon: mdiRoadVariant,
  },
  // What a drag on the terrain does to its relief.
  {
    id: 'raise',
    labelKey: 'world.sculpt',
    descriptionKey: 'sceneTools.raiseHint',
    icon: mdiBrush,
    separatorBefore: true,
  },
  {
    id: 'erase',
    labelKey: 'world.eraseTool',
    descriptionKey: 'world.eraseToolHint',
    icon: mdiEraser,
  },
  {
    id: 'smooth',
    labelKey: 'world.smooth',
    descriptionKey: 'world.smoothHint',
    icon: mdiBlur,
  },
  {
    id: 'flatten',
    labelKey: 'world.flatten',
    descriptionKey: 'world.flattenHint',
    icon: mdiArrowCollapseDown,
  },
  // The sculpt tools the studio lacks, after its Flatten.
  {
    id: 'ramp',
    labelKey: 'world.rampTool',
    descriptionKey: 'world.rampToolHint',
    icon: mdiSlopeUphill,
  },
  {
    id: 'erosion',
    labelKey: 'world.erosionTool',
    descriptionKey: 'world.erosionToolHint',
    icon: mdiImageFilterHdr,
  },
  {
    id: 'hydro',
    labelKey: 'world.hydroTool',
    descriptionKey: 'world.hydroToolHint',
    icon: mdiWeatherPouring,
  },
  {
    id: 'noise',
    labelKey: 'world.noiseTool',
    descriptionKey: 'world.noiseToolHint',
    icon: mdiGrain,
  },
  {
    id: 'mirror',
    labelKey: 'world.mirrorTool',
    descriptionKey: 'world.mirrorToolHint',
    icon: mdiFlipHorizontal,
  },
  {
    id: 'region',
    labelKey: 'world.regionTool',
    descriptionKey: 'world.regionToolHint',
    icon: mdiSelectionEllipse,
  },
  {
    id: 'copy',
    labelKey: 'world.copyTool',
    descriptionKey: 'world.copyToolHint',
    icon: mdiContentCopy,
  },
  // What a drag paints: where an edit applies, the ground's colour, where props grow.
  {
    id: 'paint',
    labelKey: 'world.paintMask',
    descriptionKey: 'world.paintMaskToolHint',
    icon: mdiDrawPen,
    separatorBefore: true,
  },
  {
    id: 'paintGround',
    labelKey: 'world.paintGround',
    descriptionKey: 'world.paintGroundToolHint',
    icon: mdiFormatPaint,
  },
  {
    id: 'scatter',
    labelKey: 'sceneTools.scatter',
    descriptionKey: 'sceneTools.scatterHint',
    icon: mdiPineTree,
  },
]

/** The `terrain.setBrush` tool a column id arms, or `null` for any other button. */
export const landscapeToolOf = (id: string): LandscapeTool | null =>
  LANDSCAPE_TOOLS.find(tool => tool.id === id)?.id ?? null

/** What each tool needs in the level: a terrain to sculpt, paint or generate on, a scatter layer. */
export type LandscapeFacts = {
  terrains: number
  scatters: number
  /** The terrain a brush would take holds an edit layer it can write into (`sculptEditOf`). */
  freeEdit: boolean
  /** That edit layer's mask is one of height or slope, which no brush paints. */
  otherMask: boolean
}

/**
 * The brushes `terrainOps.ts` runs through `strokeEdit`, which refuses a terrain with no enabled,
 * unlocked edit layer. Ramp, Mirror and Copy are left out: they arm their settings, and their own
 * button in the panel says why it cannot run.
 */
const WRITES_AN_EDIT: ReadonlySet<LandscapeTool> = new Set<LandscapeTool>([
  'raise',
  'erase',
  'smooth',
  'flatten',
  'erosion',
  'hydro',
  'noise',
  'region',
  'paint',
])

/** What the level still lacks for a tool to work, said in its tooltip; null when nothing. */
export function landscapeToolNeed(
  id: LandscapeTool,
  facts: LandscapeFacts,
): 'terrain' | 'scatter' | 'edit' | 'paintedMask' | null {
  if (id === 'create' || id === 'import') return null
  if (id === 'scatter') return facts.scatters > 0 ? null : 'scatter'
  if (facts.terrains === 0) return 'terrain'
  if (WRITES_AN_EDIT.has(id) && !facts.freeEdit) return 'edit'
  return id === 'paint' && facts.otherMask ? 'paintedMask' : null
}

/** The facts as the layers hold them, for the terrain a brush takes: the armed one, else the first. */
export function landscapeColumnFacts(
  layers: readonly WorldLayer[],
  armed: ArmedWorld,
): LandscapeFacts {
  const terrains = layers.filter((layer): layer is ReliefLayer => layer.kind === 'relief')
  const relief = armed?.kind === 'relief' ? armed : null
  const terrain = terrains.find(one => one.id === relief?.id) ?? terrains[0]
  const picked = terrain
    ? sculptEditOf([terrain], { terrainId: terrain.id, editId: relief?.editId ?? null })
    : null
  const mask = terrain?.edits.find(one => one.id === picked?.editId)?.mask?.kind
  return {
    terrains: terrains.length,
    scatters: layers.length - terrains.length,
    freeEdit: picked !== null,
    otherMask: mask !== undefined && mask !== 'painted',
  }
}
