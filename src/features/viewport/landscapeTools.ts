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
  mdiPaletteOutline,
  mdiPineTree,
  mdiResize,
  mdiRoadVariant,
  mdiSelectionEllipse,
  mdiShovel,
  mdiSlopeUphill,
  mdiTerrain,
  mdiToolboxOutline,
  mdiTrayArrowDown,
  mdiWeatherPouring,
} from '@mdi/js'
import type { ToolSections, SectionedTool } from '@/components/Toolbar/toolSections'
import {
  useLandscapeStore,
  type ArmedWorld,
  type LandscapeTool,
} from '@/features/landscape/landscapeStore'
import type { ReliefLayer, WorldLayer } from '@/model/world'
import { sculptEditOf } from '@/shared/domain/reliefStroke'
import { useLevelStore } from '@/stores/level'

/**
 * The tool column in Landscape mode: the landscape tools in the studio's column, in place of
 * the transform tools. Each one is `terrain.setBrush { tool, active: true }`; what it acts on and
 * its settings are the Landscape panel's, which holds no tool button of its own.
 *
 * Nineteen tools are too many for one column: they come in three sections, Manage, Sculpt and
 * Paint, one shown at a time (`ToolSections`), chosen in the mode menu, under its Landscape heading.
 *
 * The Sculpt, Smooth and Flatten glyphs are the studio's (`WorldToolsBrushes.tsx`).
 */

type LandscapeSection = 'manage' | 'sculpt' | 'paint'

/** A landscape tool: its id is the `terrain.setBrush` tool it arms. */
export type LandscapeColumnTool = SectionedTool & { id: LandscapeTool; section: LandscapeSection }

export const LANDSCAPE_TOOLS: readonly LandscapeColumnTool[] = [
  // The tools that manage the landscape: their settings show in the panel until its button runs
  // them.
  {
    id: 'create',
    section: 'manage',
    labelKey: 'sceneTools.newLandscape',
    descriptionKey: 'sceneTools.newLandscapeHint',
    icon: mdiTerrain,
  },
  {
    id: 'import',
    section: 'manage',
    labelKey: 'sceneTools.importHeightmap',
    descriptionKey: 'sceneTools.importHeightmapHint',
    icon: mdiTrayArrowDown,
  },
  {
    id: 'generate',
    section: 'manage',
    labelKey: 'world.generateRelief',
    descriptionKey: 'sceneTools.generateReliefHint',
    icon: mdiAutoFix,
  },
  {
    id: 'resize',
    section: 'manage',
    labelKey: 'world.resizeTool',
    descriptionKey: 'world.resizeToolHint',
    icon: mdiResize,
  },
  {
    id: 'spline',
    section: 'manage',
    labelKey: 'world.splineTool',
    descriptionKey: 'world.splineToolHint',
    icon: mdiRoadVariant,
  },
  // What a drag on the terrain does to its relief.
  {
    id: 'raise',
    section: 'sculpt',
    labelKey: 'world.sculpt',
    descriptionKey: 'sceneTools.raiseHint',
    icon: mdiBrush,
  },
  {
    id: 'erase',
    section: 'sculpt',
    labelKey: 'world.eraseTool',
    descriptionKey: 'world.eraseToolHint',
    icon: mdiEraser,
  },
  {
    id: 'smooth',
    section: 'sculpt',
    labelKey: 'world.smooth',
    descriptionKey: 'world.smoothHint',
    icon: mdiBlur,
  },
  {
    id: 'flatten',
    section: 'sculpt',
    labelKey: 'world.flatten',
    descriptionKey: 'world.flattenHint',
    icon: mdiArrowCollapseDown,
  },
  // The sculpt tools the studio lacks, after its Flatten.
  {
    id: 'ramp',
    section: 'sculpt',
    labelKey: 'world.rampTool',
    descriptionKey: 'world.rampToolHint',
    icon: mdiSlopeUphill,
  },
  {
    id: 'erosion',
    section: 'sculpt',
    labelKey: 'world.erosionTool',
    descriptionKey: 'world.erosionToolHint',
    icon: mdiImageFilterHdr,
  },
  {
    id: 'hydro',
    section: 'sculpt',
    labelKey: 'world.hydroTool',
    descriptionKey: 'world.hydroToolHint',
    icon: mdiWeatherPouring,
  },
  {
    id: 'noise',
    section: 'sculpt',
    labelKey: 'world.noiseTool',
    descriptionKey: 'world.noiseToolHint',
    icon: mdiGrain,
  },
  {
    id: 'mirror',
    section: 'sculpt',
    labelKey: 'world.mirrorTool',
    descriptionKey: 'world.mirrorToolHint',
    icon: mdiFlipHorizontal,
  },
  {
    id: 'region',
    section: 'sculpt',
    labelKey: 'world.regionTool',
    descriptionKey: 'world.regionToolHint',
    icon: mdiSelectionEllipse,
  },
  {
    id: 'copy',
    section: 'sculpt',
    labelKey: 'world.copyTool',
    descriptionKey: 'world.copyToolHint',
    icon: mdiContentCopy,
  },
  // What a drag paints: where an edit applies, the ground's colour, where props grow.
  {
    id: 'paint',
    section: 'paint',
    labelKey: 'world.paintMask',
    descriptionKey: 'world.paintMaskToolHint',
    icon: mdiDrawPen,
  },
  {
    id: 'paintGround',
    section: 'paint',
    labelKey: 'world.paintGround',
    descriptionKey: 'world.paintGroundToolHint',
    icon: mdiFormatPaint,
  },
  {
    id: 'scatter',
    section: 'paint',
    labelKey: 'sceneTools.scatter',
    descriptionKey: 'sceneTools.scatterHint',
    icon: mdiPineTree,
  },
]

/** The column's three sections, and the tools that fill them. */
export const LANDSCAPE_SECTIONS: ToolSections = {
  list: [
    {
      id: 'manage',
      labelKey: 'sceneTools.landscapeManage',
      descriptionKey: 'sceneTools.landscapeManageHint',
      icon: mdiToolboxOutline,
    },
    {
      id: 'sculpt',
      labelKey: 'sceneTools.landscapeSculpt',
      descriptionKey: 'sceneTools.landscapeSculptHint',
      icon: mdiShovel,
    },
    {
      id: 'paint',
      labelKey: 'sceneTools.landscapePaint',
      descriptionKey: 'sceneTools.landscapePaintHint',
      icon: mdiPaletteOutline,
    },
  ],
  tools: LANDSCAPE_TOOLS,
}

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

/**
 * The column's grey rule as the level and the brush stand now, for a gesture no column is drawn
 * for (`editor.setMode` arming a section's tool): a landscape tool the level lacks something for.
 */
export function landscapeGreyNow(): (id: string) => boolean {
  const layers = useLevelStore.getState().level?.world?.layers ?? []
  const facts = landscapeColumnFacts(layers, useLandscapeStore.getState().armedWorld)
  return id => {
    const tool = landscapeToolOf(id)
    return tool !== null && landscapeToolNeed(tool, facts) !== null
  }
}
