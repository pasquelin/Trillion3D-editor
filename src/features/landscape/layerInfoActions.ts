import { z } from 'zod'
import { defineAction, type ActionDef } from '@/core/actions/registry'
import { landscapeOf, layerInfoOf, setLayerInfo } from '@/model/landscapeEdits'
import { GroundMaterialChannel } from '@/model/world'
import { layersOf, terrainOf } from '@/model/worldEdits'
import { groundSurfaceAt, loadGroundFiles } from '@/runtime/groundLayers'
import { editLevel, noLevel, requireLevel } from '@/stores/level'
import { editorTerrainFiles } from './terrainProject'

/**
 * The Layer Info of a terrain's paint layers: the physical material a game reads underfoot, the
 * hardness the Erosion tool meets, and the least weight a layer needs to count as the ground.
 * Kept in the scene's landscape field, beside the paint layers ADS's format holds.
 */
export const LAYER_INFO_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'terrain.setLayerInfo',
    title: 'actions.terrain.setLayerInfo',
    description:
      'Sets the Layer Info of one paint layer of a terrain (channel r, g, b or a): physicalMaterial, a name the game reads underfoot with game.surfaceAt (Gravel, Snow…; empty for none); hardness 0 to 1, how much the layer resists the Erosion tool when its erosionUseLayerHardness is on (default 0); minimumWeight 0 to 1, the least weight it needs to count as the ground at a point (default 0). Only the fields given change. One undo step; returns the layer’s info.',
    input: z.object({
      id: z.string(),
      channel: GroundMaterialChannel,
      physicalMaterial: z.string().max(64).optional(),
      hardness: z.number().min(0).max(1).optional(),
      minimumWeight: z.number().min(0).max(1).optional(),
    }),
    risk: 'edit',
    unavailable: noLevel,
    run: ({ id, channel, ...patch }) => {
      terrainOf(requireLevel(), id)
      const material = patch.physicalMaterial
      const named = material === undefined ? patch : { ...patch, physicalMaterial: material.trim() }
      const next = editLevel(
        `terrain:${id}:layerInfo:${channel}:${Object.keys(named).join(',')}`,
        level => setLayerInfo(level, id, channel, named),
      )
      return layerInfoOf(next, id, channel)
    },
  }),
  defineAction({
    name: 'terrain.surfaceAt',
    title: 'actions.terrain.surfaceAt',
    description:
      'The ground at world x, z, as a game script reads it with game.surfaceAt: the terrain there, its height in metres, the paint layer most painted (past its Layer Info’s minimumWeight), that layer’s weight and its physicalMaterial (null when it names none); null off every terrain.',
    input: z.object({ x: z.number(), z: z.number() }),
    risk: 'read',
    unavailable: noLevel,
    run: async ({ x, z: at }) => {
      const level = requireLevel()
      const layers = layersOf(level)
      await loadGroundFiles(layers, editorTerrainFiles)
      return {
        surface: groundSurfaceAt(layers, editorTerrainFiles, landscapeOf(level).layerInfos, x, at),
      }
    },
  }),
]
