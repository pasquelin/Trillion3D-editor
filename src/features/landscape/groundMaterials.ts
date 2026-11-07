import {
  GROUND_MATERIAL_CHANNELS,
  type GroundMaterialChannel,
  type GroundMaterialLayer,
  type ReliefLayer,
  type ScatterLayer,
  type WorldLayer,
} from '@/model/world'
import { MAX_GROUND_MATERIALS } from '@/shared/domain/world'
import { act } from '@/core/actions/registry'
import { setBrush } from './worldLayers'

/**
 * A terrain's paint layers: its ground materials, one per channel of the weights picture. What
 * the Couches de peinture section and the column's Add and Remove menus share, each change
 * through `terrain.setGroundMaterials`.
 */

/** The paint layer the brush paints: the one armed, else the terrain's first. */
export function activeGround(
  terrain: ReliefLayer,
  channel: GroundMaterialChannel | undefined,
): GroundMaterialLayer | undefined {
  const active = channel ?? terrain.groundMaterials[0]?.channel
  return terrain.groundMaterials.find(material => material.channel === active)
}

export const writeGround = (terrain: ReliefLayer, materials: readonly GroundMaterialLayer[]) =>
  act('terrain.setGroundMaterials', { id: terrain.id, materials })

export const armGround = (terrain: ReliefLayer, channel: GroundMaterialChannel | null) =>
  setBrush({
    layer: {
      kind: 'relief',
      id: terrain.id,
      editId: null,
      ...(channel ? { materialChannel: channel } : {}),
    },
  })

/** Whether one more fits, copied from the active one: a layer needs a picture to exist. */
export const canAddGround = (terrain: ReliefLayer) =>
  terrain.groundMaterials.length > 0 && terrain.groundMaterials.length < MAX_GROUND_MATERIALS

export function addGround(terrain: ReliefLayer, channel: GroundMaterialChannel | undefined): void {
  const free = GROUND_MATERIAL_CHANNELS.find(
    candidate => !terrain.groundMaterials.some(material => material.channel === candidate),
  )
  const source = activeGround(terrain, channel)
  if (!free || !source) return
  writeGround(terrain, [...terrain.groundMaterials, { ...source, channel: free }])
  armGround(terrain, free)
}

export function removeGround(
  terrain: ReliefLayer,
  channel: GroundMaterialChannel | undefined,
): void {
  const active = activeGround(terrain, channel)
  if (!active) return
  const remaining = terrain.groundMaterials.filter(material => material.channel !== active.channel)
  writeGround(terrain, remaining)
  armGround(terrain, remaining[0]?.channel ?? null)
}

/** The enabled, painted terrain under a scatter: what its mask can be derived from. */
export function paintedTerrainUnder(
  layers: readonly WorldLayer[],
  scatter: ScatterLayer,
): ReliefLayer | undefined {
  return layers.find(
    (layer): layer is ReliefLayer =>
      layer.kind === 'relief' &&
      layer.enabled &&
      layer.groundWeights !== null &&
      layer.origin.x < scatter.origin.x + scatter.size.x &&
      layer.origin.x + layer.size.x > scatter.origin.x &&
      layer.origin.z < scatter.origin.z + scatter.size.z &&
      layer.origin.z + layer.size.z > scatter.origin.z,
  )
}
