import type { Need } from '@/features/details/fieldNeeds'
import type {
  ReliefLayer,
  ReliefSculpt,
  ScatterLayer,
  TerrainEditLayer,
  WorldLayer,
} from '@/model/world'
import { enabledTerrains } from '@/shared/domain/world'

/**
 * What a row of a world layer's Details waits on before a change does anything, first thing first:
 * the row stays in sight, greyed, its tooltip saying what to do. Each wait is proven where it
 * reads: a refusal of `worldEdits.ts`, or a branch of the code that draws the layer.
 */

/** The sentences only this panel says, under `world.needs`: where to act, in the layers or a tool. */
const SAID = {
  unlockLayer: true,
  showLayer: true,
  addModel: true,
  paintMask: true,
  crossedLimits: true,
  needTerrain: true,
  unlockEdit: true,
  showEdit: true,
  showTerrain: true,
  unlockSculpt: true,
  unlockPlacement: true,
  sculptEdit: true,
}

type LayerSay = keyof typeof SAID

export const LAYER_SAYS: readonly string[] = Object.keys(SAID)

export type LayerWait = Need

const said = (say: LayerSay): LayerWait => ({ own: `world.needs.${say}` })

const raise = (key: string): LayerWait => ({ turn: 'raise', names: [{ key }], past: 0 })

export const hasChunks = (sculpt: ReliefSculpt | undefined) => (sculpt?.chunks.length ?? 0) > 0

/** Why `scatterPosesOf` picks no model whatever the rules say (`scatterGenerate.ts`), or null. */
function picksNothing(scatter: ScatterLayer): LayerWait | null {
  if (scatter.assets.length === 0) return said('addModel')
  // `pickAsset` draws over the weights' sum: at 0 it answers no model.
  return scatter.assets.every(asset => asset.weight <= 0) ? raise('world.assetWeight') : null
}

export type ScatterWaits = {
  /** Taking a model out of the list. */
  remove: LayerWait | null
  /** A model's weight. */
  weight: LayerWait | null
  density: LayerWait | null
  /** The altitude and slope limits. */
  limit: LayerWait | null
  /** Spacing, seed, size, rotation and tilt. */
  rule: LayerWait | null
  /** Follow relief and slope align, which read the terrains' ground. */
  relief: LayerWait | null
}

export function scatterWaits(scatter: ScatterLayer, layers: readonly WorldLayer[]): ScatterWaits {
  // `patchScatter` refuses all but its name, eye and padlock on a locked layer.
  const held = scatter.locked ? said('unlockLayer') : null
  // `scatterPosesOf` returns nothing for a hidden layer.
  const shown = held ?? (scatter.enabled ? null : said('showLayer'))
  // `paintedWeightAt`: a chunk the mask lacks weighs 0.
  const empty =
    scatter.mask?.kind === 'painted' && !hasChunks(scatter.mask.weights) ? said('paintMask') : null
  const picked = picksNothing(scatter)
  const placing = shown ?? picked ?? empty
  // `scatterPosesOf`: at a chance of 0 a cell draws no prop.
  const dense = scatter.rules.density > 0 ? null : raise('world.density')
  // `acceptedAt`: no ground stands both under a maximum and over a higher minimum.
  const { altitudeMin, altitudeMax, slopeMin, slopeMax } = scatter.rules
  const crossed = altitudeMin > altitudeMax || slopeMin > slopeMax ? said('crossedLimits') : null
  const rule = placing ?? dense ?? crossed
  // No terrain shown: the ground is flat and never moves (`FLAT_SCATTER_GROUND`, `groundUnder`).
  const ground = enabledTerrains(layers).length > 0 ? null : said('needTerrain')
  return {
    remove: held,
    // The weights, the density and the limits free each other, so none waits on one that waits on
    // it: greyed both ways, the person could never get out.
    weight: shown ?? empty ?? (picked ? null : (dense ?? crossed)),
    density: placing ?? (dense ? null : crossed),
    limit: placing ?? (crossed ? null : dense),
    rule,
    relief: rule ?? ground,
  }
}

export type TerrainWaits = { heights: LayerWait | null; place: LayerWait | null }

export function terrainWaits(terrain: ReliefLayer): TerrainWaits {
  // A hidden terrain is neither drawn nor walked on (`enabledTerrains`).
  const shown = terrain.enabled ? null : said('showTerrain')
  return {
    // The sculpt padlock holds the heights as it holds the brushes; `patchTerrain` refuses a
    // move under the placement one.
    heights: terrain.locked.sculpt ? said('unlockSculpt') : shown,
    place: terrain.locked.placement ? said('unlockPlacement') : shown,
  }
}

/** An edit layer's strength: `patchTerrainEdit` refuses it locked; `reliefReader` reads it. */
export function editWait(terrain: ReliefLayer, edit: TerrainEditLayer): LayerWait | null {
  if (edit.locked) return said('unlockEdit')
  if (!edit.enabled) return said('showEdit')
  if (!terrain.enabled) return said('showTerrain')
  // The strength multiplies what was sculpted; the brush itself waits on the sculpt padlock.
  if (!hasChunks(edit.sculpt)) return said(terrain.locked.sculpt ? 'unlockSculpt' : 'sculptEdit')
  return null
}
