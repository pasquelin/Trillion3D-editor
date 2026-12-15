import { z } from 'zod'
import { defineAction, ofModule, type ActionDef } from '@/core/actions/registry'
import { infosOf, LAYER_BLENDS } from '@/model/landscape'
import { layerInfoOf, setLayerInfo } from '@/model/landscapeEdits'
import { GroundMaterialChannel } from '@/model/world'
import { layersOf, terrainOf } from '@/model/worldEdits'
import { groundSurfaceAt, loadGroundFiles } from '@/runtime/groundLayers'
import { editLevel, noLevel, noLevelOpen, requireLevel } from '@/stores/level'
import { editorTerrainFiles } from './terrainProject'

/**
 * The Layer Info of a terrain's paint layers: the physical material a game reads underfoot, the
 * hardness the Erosion tool meets, the least weight a layer needs to count as the ground, and what
 * a tyre leaves on it.
 * Kept in the scene's landscape field, beside the paint layers ADS's format holds. Every one the
 * terrain's (`ofModule`), a physical material's sliding and bouncing the physics' too.
 */
export const LAYER_INFO_ACTIONS: ActionDef[] = ofModule('terrain', [
  defineAction({
    name: 'terrain.setLayerInfo',
    title: 'actions.terrain.setLayerInfo',
    description:
      "Sets the Layer Info of one paint layer of a terrain (channel r, g, b or a): physicalMaterial, a name the game reads underfoot with game.surfaceAt (Gravel, Snow…; empty for none); hardness 0 to 1, how much the layer resists the Erosion tool when its erosionUseLayerHardness is on (default 0); minimumWeight 0 to 1, the least weight it needs to count as the ground at a point (default 0); mask true or false, a layer painted only for what names it (a grass type's layer, a variety of blades' heightLayer: a mown strip, a path), never drawn and never the ground underfoot, whose blend, physicalMaterial, minimumWeight, hardness, friction, restitution, rubber and print are kept but read by nothing while it is one (default false); blend weight, height or alpha, how the terrain mixes the layer in (weight adds it by its weight; height sharpens its weight against the others so the most painted wins the transitions, no height picture per layer is read yet; alpha lays it over all the other layers, last, by its weight; default weight); friction 0 and up and restitution 0 to 1 of its physical material (default 0.7 and 0, read once physicalMaterial is named); rubber 0 to 1, the share of a sliding tyre's rubber it keeps (1 a road, near 0 a loose or soft ground; default 1), and print 0 to 1, the share of print a loaded tyre or track presses into it (0 a hard ground, 0.5 sand, 0.6 snow, 0.8 mud; default 0): the tyre marks', read once physicalMaterial is named. Only the fields given change. One undo step; returns the layer’s info.",
    input: z.object({
      id: z.string(),
      channel: GroundMaterialChannel,
      physicalMaterial: z.string().max(64).optional(),
      hardness: z.number().min(0).max(1).optional(),
      minimumWeight: z.number().min(0).max(1).optional(),
      mask: z.boolean().optional(),
      blend: z.enum(LAYER_BLENDS).optional(),
      friction: z.number().min(0).optional(),
      restitution: z.number().min(0).max(1).optional(),
      rubber: z.number().min(0).max(1).optional(),
      print: z.number().min(0).max(1).optional(),
    }),
    risk: 'edit',
    unavailable: noLevel,
    // How the bodies slide and bounce on the layer: the simulation's alone; what a tyre leaves on
    // it, the tyre marks' too, laid by the simulation's vehicles; its name, the game's.
    module: ({ friction, restitution, rubber, print }) => {
      const marked = rubber !== undefined || print !== undefined
      const simulated = marked || friction !== undefined || restitution !== undefined
      return [simulated ? 'physics' : undefined, marked ? 'marks' : undefined]
    },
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
      'The ground at world x, z, as a game script reads it with game.surfaceAt: the topmost terrain there, its height in metres, the paint layer that dominates (by the engine’s rule: the most weight over the quad’s four corners, at least its Layer Info’s minimumWeight), that layer’s weight and its physicalMaterial (null when it names none); null off every terrain.',
    input: z.object({ x: z.number(), z: z.number() }),
    risk: 'read',
    unavailable: noLevelOpen,
    run: async ({ x, z: at }) => {
      const level = requireLevel()
      const layers = layersOf(level)
      await loadGroundFiles(layers, editorTerrainFiles)
      return {
        surface: groundSurfaceAt(layers, editorTerrainFiles, infosOf(level), x, at),
      }
    },
  }),
])
