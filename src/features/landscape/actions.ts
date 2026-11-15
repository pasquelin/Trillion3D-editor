import { z } from 'zod'
import { defineAction, editContext, ofModule, type ActionDef } from '@/core/actions/registry'
import { newId } from '@/model/factory'
import { dropTerrainLandscape } from '@/model/landscapeEdits'
import {
  BrushPath,
  GroundMaterialChannel,
  GroundMaterialLayer,
  ReliefMask,
  ScatterAsset,
  ScatterCategory,
  ScatterFollowRelief,
  ScatterRules,
  Size,
  WorldLayer,
  XZ,
  type ReliefLayer,
  type ScatterLayer,
  type WorldLayer as WorldLayerT,
} from '@/model/world'
import {
  addTerrainEdit,
  addWorldLayer,
  layersOf,
  patchScatter,
  patchTerrain,
  patchTerrainEdit,
  removeTerrainEdit,
  removeWorldLayer,
  reorderTerrainEdits,
  reorderWorldLayers,
  scatterOf,
  setGroundMaterials,
  setTerrainEditMask,
  terrainOf,
  withLayers,
} from '@/model/worldEdits'
import {
  DEFAULT_RELIEF_NOISE,
  RELIEF_NOISE_KINDS,
  type ReliefNoise,
} from '@/shared/domain/reliefNoise'
import { DEFAULT_SCATTER_RULES, scatterLayer } from '@/shared/domain/scatter'
import { terrainEditLayer } from '@/shared/domain/world'
import { currentTerrainView } from '@/engine/terrainViewRegistry'
import { SCATTER_DRAW_CAP, terrainHeightAt } from '@/runtime/scatterSurface'
import { editLevel, noLevel, noLevelOpen, requireLevel, useLevelStore } from '@/stores/level'
import { showToolSection } from '@/stores/toolSections'
import { DEFAULT_COMPONENTS, MOST_SAMPLES, mostComponents } from './landscapeComponents'
import { COMPONENT_SIZES } from '@/shared/domain/reliefMetrics'
import {
  ArmedWorld,
  BRUSH,
  litTool,
  PanelTool,
  useLandscapeStore,
  type BrushTool,
} from './landscapeStore'
import {
  ExtraBrush,
  SculptSettings,
  sculptSettingsOf,
  SculptStrokeTool,
  useSculptSettings,
} from './sculptSettings'
import { dabsOf } from '@/engine/brushStroke'
import { HeightmapFit } from './heightmapOptions'
import { editorTerrainFiles, resolutionOf } from './terrainProject'

/** The terrain runners, read when an action first runs: the catalogue needs only the schemas. */
const ops = () => import('./terrainOps')

/** The stroke tools as an agent names them: the mask brush by what it paints. */
const ActionStrokeTool = z.enum([
  ...SculptStrokeTool.exclude(['paint', 'unpaint']).options,
  'paintMask',
  'unpaintMask',
])

/**
 * The Landscape mode as actions: AI Desktop Studio's terrain and scatter commands
 * (`reliefCommands.ts`, `scatterCommands.ts`, `world.setLayers`), and what its World panel and
 * brushes do, so an agent can build a terrain, sculpt it, paint it and scatter props alone.
 */

/**
 * Powers of two only: the engine's landscape actor will halve a component for each level of
 * detail (64 → 32 → 16 quads), keeping its samples, so a component must divide down evenly.
 */
const Grain = z.literal(COMPONENT_SIZES)
const Elevation = z
  .object({ min: z.number(), max: z.number() })
  .describe('World Y that sample 0 and sample 1 map to, in metres')

const Brush = {
  radius: z.number().min(0.01).max(1000).default(BRUSH.radius.value).describe('Metres'),
  strength: z
    .number()
    .min(0)
    .max(1)
    .default(BRUSH.amount.value)
    .describe(
      'One dab, in sample space (×elevation span metres for a raise); the panel’s Intensity',
    ),
  falloff: z
    .number()
    .min(0)
    .max(1)
    .default(BRUSH.falloff.value)
    .describe('0 = hard edge, 1 = fades from the centre'),
}

const Noise = z.object({
  seed: z.number().int().default(DEFAULT_RELIEF_NOISE.seed),
  kind: z
    .enum(RELIEF_NOISE_KINDS)
    .default(DEFAULT_RELIEF_NOISE.kind)
    .describe('fbm = rolling hills, ridged = sharp crests, billow = rounded hills'),
  scale: z
    .number()
    .positive()
    .default(DEFAULT_RELIEF_NOISE.scale)
    .describe('Metres between the largest hills'),
  octaves: z.number().int().min(1).max(10).default(DEFAULT_RELIEF_NOISE.octaves),
  persistence: z.number().min(0).max(1).default(DEFAULT_RELIEF_NOISE.persistence),
  lacunarity: z.number().min(1).max(4).default(DEFAULT_RELIEF_NOISE.lacunarity),
  warp: z.number().min(0).max(1).default(DEFAULT_RELIEF_NOISE.warp),
  falloff: z.number().min(0).max(1).default(DEFAULT_RELIEF_NOISE.falloff).describe('1 = an island'),
  terraces: z.number().int().min(0).max(64).default(DEFAULT_RELIEF_NOISE.terraces),
  erosion: z.number().int().min(0).max(10).default(DEFAULT_RELIEF_NOISE.erosion),
})

const Mask = z.union([z.object({ kind: z.literal('none') }), ReliefMask])
const maskOf = (mask: z.infer<typeof Mask>) => (mask.kind === 'none' ? undefined : mask)

/** A layer as an agent reads it: the packed deltas counted, not spelled out. */
function summary(layer: WorldLayerT) {
  if (layer.kind === 'scatter') {
    const { mask, ...rest } = layer
    return { ...rest, mask: mask ? maskSummary(mask) : null }
  }
  return {
    ...layer,
    resolution: resolutionOf(layer),
    edits: layer.edits.map(({ sculpt, mask, ...edit }) => ({
      ...edit,
      sculptedChunks: sculpt?.chunks.length ?? 0,
      mask: mask ? maskSummary(mask) : null,
    })),
  }
}

const maskSummary = (mask: z.infer<typeof ReliefMask>) =>
  mask.kind === 'painted' ? { kind: 'painted', paintedChunks: mask.weights.chunks.length } : mask

const arm = (armed: z.infer<typeof ArmedWorld>) => useLandscapeStore.setState({ armedWorld: armed })

/** Every one the terrain's (`ofModule`): refused while the project switches it off. */
export const TERRAIN_ACTIONS: ActionDef[] = ofModule('terrain', [
  defineAction({
    name: 'terrain.list',
    title: 'actions.terrain.list',
    description:
      'Lists the scene’s world layers in drawing order: terrains (kind relief: heightmap file, origin = min corner, size, elevation, edit layers, ground materials) and prop scatters (kind scatter: assets, rules, mask). Start here before any terrain.* call.',
    input: z.object({}),
    risk: 'read',
    unavailable: noLevelOpen,
    run: () => layersOf(requireLevel()).map(summary),
  }),
  defineAction({
    name: 'terrain.get',
    title: 'actions.terrain.get',
    description:
      'Returns one world layer exactly as the scene stores it (AI Desktop Studio’s format: packed base64 deltas per chunk included).',
    input: z.object({ id: z.string() }),
    risk: 'read',
    unavailable: noLevelOpen,
    run: ({ id }) => {
      const found = layersOf(requireLevel()).find(layer => layer.id === id)
      if (!found) throw new Error(`No world layer ${id}`)
      return found
    },
  }),
  defineAction({
    name: 'terrain.create',
    title: 'actions.terrain.create',
    description:
      'Adds a landscape: an OpenEXR heightmap written under Terrain/<name>/ (the terrain role’s folder, found by its role marker; <name>-2… when taken) and one edit layer to sculpt in. Flat at elevation.min, or hills when noise is given (see terrain.generate). Size it either by components — components {x, z}, grain (quads per component side) and quad (metres between samples), from which size and samples follow — or by size and resolution, where a grain given must make whole components: resolution = k × grain + 1 (129 by default takes 16, 32, 64 or 128), else it is refused. Defaults: 2 × 2 components of 64 quads, 0.5 m apart: 64 × 64 m centred on the origin, 129 samples a side. Returns the terrain.',
    input: z.object({
      name: z.string().optional(),
      origin: XZ.optional().describe('Min corner (smallest x and z); absent, centred on 0,0'),
      components: z
        .object({ x: z.number().int().min(1), z: z.number().int().min(1) })
        .optional()
        .describe('Components along X and Z; excludes size and resolution'),
      grain: Grain.optional().describe(
        'Quads per component side, the chunk the terrain is built and sculpted in (default 64); without components, resolution − 1 must be a multiple of it',
      ),
      quad: z
        .number()
        .positive()
        .optional()
        .describe('Metres between two samples, with components (default 0.5)'),
      size: Size.optional(),
      resolution: z.number().int().min(2).max(MOST_SAMPLES).optional().describe('Samples per side'),
      elevation: Elevation.optional(),
      noise: Noise.optional(),
    }),
    risk: 'edit',
    unavailable: noLevel,
    run: async input => {
      if (input.components && (input.size || input.resolution))
        throw new Error('components sets the size and the resolution: give one or the other')
      if (input.components) {
        const grain = input.grain ?? DEFAULT_COMPONENTS.grain
        const most = mostComponents(grain)
        if (input.components.x > most || input.components.z > most)
          throw new Error(
            `At ${grain} quads a component, a side holds at most ${most} components (${MOST_SAMPLES} samples)`,
          )
      }
      const made = await (await ops()).createTerrain(input)
      arm({ kind: 'relief', id: made.id, editId: made.edits[0]?.id ?? null })
      return summary(made)
    },
  }),
  defineAction({
    name: 'terrain.generate',
    title: 'actions.terrain.generate',
    description:
      'Replaces a terrain’s base heightmap by seeded noise (a new .exr file; undo points back at the old one). Edit layers are kept on top; a new resolution is refused while they hold sculpt or a painted mask. elevation sets the metres the 0..1 noise spans.',
    input: Noise.extend({
      id: z.string(),
      resolution: z.number().int().min(2).max(MOST_SAMPLES).optional(),
      elevation: Elevation.optional(),
    }),
    risk: 'edit',
    unavailable: noLevel,
    run: async ({ id, resolution, elevation, ...noise }) => {
      const options = { ...(resolution ? { resolution } : {}), ...(elevation ? { elevation } : {}) }
      const generated: ReliefNoise = noise
      return summary(await (await ops()).generateTerrain(id, generated, options))
    },
  }),
  defineAction({
    name: 'terrain.importHeightmap',
    title: 'actions.terrain.importHeightmap',
    description:
      'Lays a heightmap file of the project under a terrain (id), or under a new one named after the file when id is absent: OpenEXR (float, first channel, e.g. from AI Desktop Studio — used as it is when nothing else is asked), PNG of 8 or 16 bits (first channel) or RAW 16-bit little-endian (.r16 / .raw; width when it is no square), from World Machine, Gaea or other terrain tools. fit makes the resolution whole components of the terrain’s grain: keep (refused when it is not), resample, pad (edge repeated), crop. quad: metres between samples of a new terrain (1). elevation: world heights the file’s 0 and 1 map to (a new terrain from PNG or RAW takes −256 to 256 m). flipZ: the first row at the largest Z. Refused when another resolution would shear sculpted or painted edit layers. Returns the terrain.',
    input: z.object({
      id: z.string().optional(),
      path: z.string().describe('Project path of a .exr, .png, .r16 or .raw file'),
      fit: HeightmapFit.optional(),
      quad: z.number().positive().optional(),
      elevation: Elevation.optional(),
      flipZ: z.boolean().optional(),
      width: z.number().int().min(2).max(MOST_SAMPLES).optional(),
    }),
    risk: 'edit',
    unavailable: noLevel,
    run: async ({ id, ...input }) => {
      // The file readers and the resampling load at the first import, out of the boot bundle.
      const { importHeightmapFile } = await import('./heightmapTransfer')
      const made = await importHeightmapFile({ ...input, ...(id ? { terrainId: id } : {}) })
      if (!id) arm({ kind: 'relief', id: made.id, editId: made.edits[0]?.id ?? null })
      return summary(made)
    },
  }),
  defineAction({
    name: 'terrain.update',
    title: 'actions.terrain.update',
    description:
      'Changes a terrain: name, enabled (shown), locked { sculpt, placement }, origin, size (stretches the relief over the same samples; terrain.grow adds ground), elevation (rescales the whole relief, edit layers included), grain (quads per component side: 16, 32, 64, 128 or 256; refused unless the heightmap’s samples a side are a whole number of components, k × grain + 1, and while an edit layer holds sculpt or a painted mask, stored by the components it has).',
    input: z.object({
      id: z.string(),
      name: z.string().optional(),
      enabled: z.boolean().optional(),
      locked: z
        .object({ sculpt: z.boolean().optional(), placement: z.boolean().optional() })
        .optional(),
      origin: XZ.optional(),
      size: Size.optional(),
      elevation: Elevation.optional(),
      grain: Grain.optional(),
    }),
    risk: 'edit',
    unavailable: noLevel,
    run: async ({ id, locked, ...patch }) => {
      // Read only for a grain, its write inside the gesture taken before the read (`editContext`).
      const within = editContext()
      if (patch.grain !== undefined) await (await ops()).checkGrain(id, patch.grain)
      const held = terrainOf(requireLevel(), id)
      const next = within(() =>
        editLevel(`terrain:${id}:${Object.keys(patch).join(',')}`, current =>
          patchTerrain(current, id, {
            ...patch,
            ...(locked ? { locked: { ...held.locked, ...locked } } : {}),
          }),
        ),
      )
      return summary(terrainOf(next, id))
    },
  }),
  defineAction({
    name: 'terrain.remove',
    title: 'actions.terrain.remove',
    description:
      'Removes a world layer (terrain or scatter), and a terrain’s splines and Layer Infos with it. Undoable; its files stay in the project.',
    input: z.object({ id: z.string() }),
    risk: 'edit',
    unavailable: noLevel,
    run: ({ id }) => {
      editLevel(`terrain:remove:${id}`, current =>
        dropTerrainLandscape(removeWorldLayer(current, id), id),
      )
      const armed = useLandscapeStore.getState().armedWorld
      if (armed?.id === id) arm(null)
      return { removed: id }
    },
  }),
  defineAction({
    name: 'terrain.reorder',
    title: 'actions.terrain.reorder',
    description:
      'Puts the world layers in this order (ids); where terrains overlap, the earlier wins.',
    input: z.object({ order: z.array(z.string()).min(1) }),
    risk: 'edit',
    unavailable: noLevel,
    run: ({ order }) => {
      editLevel('terrain:reorder', current => reorderWorldLayers(current, order))
      return layersOf(requireLevel()).map(layer => layer.id)
    },
  }),
  defineAction({
    name: 'terrain.setLayers',
    title: 'actions.terrain.setLayers',
    description:
      'Replaces every world layer at once with a complete list in AI Desktop Studio’s format (world.setLayers there). Refused whole if one layer is invalid.',
    input: z.object({ layers: z.array(WorldLayer) }),
    risk: 'edit',
    unavailable: noLevel,
    run: ({ layers }) => {
      editLevel('terrain:setLayers', current => withLayers(current, layers))
      return layers.map(summary)
    },
  }),
  defineAction({
    name: 'terrain.addEdit',
    title: 'actions.terrain.addEdit',
    description:
      'Adds an edit layer (a named, blendable overlay of sculpt deltas) on top of a terrain. Returns its id.',
    input: z.object({ id: z.string(), name: z.string().optional() }),
    risk: 'edit',
    unavailable: noLevel,
    run: ({ id, name }) => {
      const edit = terrainEditLayer({ id: newId('edit'), ...(name ? { name } : {}) })
      editLevel(`terrain:${id}:edits:add:${edit.id}`, current => addTerrainEdit(current, id, edit))
      arm({ kind: 'relief', id, editId: edit.id })
      return edit
    },
  }),
  defineAction({
    name: 'terrain.updateEdit',
    title: 'actions.terrain.updateEdit',
    description:
      'Changes an edit layer: name, enabled, locked, alpha (signed blend weight, 1 = as sculpted, -1 = inverted).',
    input: z.object({
      id: z.string(),
      editId: z.string(),
      name: z.string().optional(),
      enabled: z.boolean().optional(),
      locked: z.boolean().optional(),
      alpha: z.number().min(-1).max(1).optional(),
    }),
    risk: 'edit',
    unavailable: noLevel,
    run: ({ id, editId, ...patch }) => {
      const next = editLevel(
        `terrain:${id}:edit:${editId}:${Object.keys(patch).join(',')}`,
        current => patchTerrainEdit(current, id, editId, patch),
      )
      return summary(terrainOf(next, id))
    },
  }),
  defineAction({
    name: 'terrain.removeEdit',
    title: 'actions.terrain.removeEdit',
    description: 'Removes an edit layer and everything sculpted in it. Refused when it is locked.',
    input: z.object({ id: z.string(), editId: z.string() }),
    risk: 'edit',
    unavailable: noLevel,
    run: ({ id, editId }) => {
      editLevel(`terrain:${id}:edits:remove:${editId}`, current =>
        removeTerrainEdit(current, id, editId),
      )
      const armed = useLandscapeStore.getState().armedWorld
      if (armed?.kind === 'relief' && armed.editId === editId)
        arm({ kind: 'relief', id, editId: null })
      return { removed: editId }
    },
  }),
  defineAction({
    name: 'terrain.reorderEdits',
    title: 'actions.terrain.reorderEdits',
    description: 'Puts a terrain’s edit layers in this order (ids). Locked layers cannot move.',
    input: z.object({ id: z.string(), order: z.array(z.string()).min(1) }),
    risk: 'edit',
    unavailable: noLevel,
    run: ({ id, order }) => {
      editLevel(`terrain:${id}:edits:reorder`, current => reorderTerrainEdits(current, id, order))
      return terrainOf(requireLevel(), id).edits.map(edit => edit.id)
    },
  }),
  defineAction({
    name: 'terrain.setMask',
    title: 'actions.terrain.setMask',
    description:
      'Limits where an edit layer changes the relief: none, painted (then paint it with terrain.sculpt tool paintMask), height { min, max } in metres or slope { min, max } in degrees.',
    input: z.object({ id: z.string(), editId: z.string(), mask: Mask }),
    risk: 'edit',
    unavailable: noLevel,
    run: ({ id, editId, mask }) => {
      const next = editLevel(`terrain:${id}:edit:${editId}:mask`, current =>
        setTerrainEditMask(current, id, editId, maskOf(mask)),
      )
      return summary(terrainOf(next, id))
    },
  }),
  defineAction({
    name: 'terrain.sculpt',
    title: 'actions.terrain.sculpt',
    description:
      'Runs a brush along points on a terrain, into an edit layer (editId, or the first enabled unlocked one): raise, lower (raise and lower build a flat-topped plateau with settings.clay), smooth (towards the neighbours’ mean, settings.smoothKernel wide), flatten (towards target metres, or the height under the first point; settings.flattenMode both, raise, lower, interval, terrace), paintMask / unpaintMask (paints or erases the edit’s painted mask), erase (takes this edit layer’s own sculpt back towards nothing), noise (bumps, settings.noiseMode and noiseScale), erosion (thermal: soil slides off slopes steeper than settings.erosionThreshold), hydro (rain carves gullies), region / unregion (paints or erases the session’s region: no document change; every brush is then multiplied by it while settings.useRegion, inverted while settings.negativeRegion, both on by default; settings.brushKind circle, alpha, pattern or component shapes every brush). settings overrides the session’s tool settings for this call only (terrain.setToolSettings sets them). One undo step. Returns the dabs laid and chunks changed.',
    input: z.object({
      id: z.string(),
      editId: z.string().optional(),
      tool: ActionStrokeTool,
      points: BrushPath,
      ...Brush,
      target: z.number().optional().describe('Flatten: the world height to level to, in metres'),
      settings: SculptSettings.partial().optional(),
    }),
    risk: 'edit',
    unavailable: noLevel,
    run: async ({ id, editId, tool, points, radius, strength, falloff, target, settings }) =>
      (await ops()).sculptTerrain(
        id,
        editId,
        {
          tool: tool === 'paintMask' ? 'paint' : tool === 'unpaintMask' ? 'unpaint' : tool,
          dabs: dabsOf(points, radius),
          radius,
          amount: strength,
          falloff,
          ...(target !== undefined ? { target } : {}),
          settings: { ...sculptSettingsOf(useSculptSettings.getState()), ...settings },
        },
        `terrain:${id}:sculpt:${newId('stroke')}`,
      ),
  }),
  defineAction({
    name: 'terrain.setGroundMaterials',
    title: 'actions.terrain.setGroundMaterials',
    description:
      'Sets up to four ground materials of a terrain, one per channel (r, g, b, a) of its weights picture: albedo (a texture path), optional normal. Paint where each shows with terrain.paint.',
    input: z.object({ id: z.string(), materials: z.array(GroundMaterialLayer).max(4) }),
    risk: 'edit',
    unavailable: noLevel,
    run: ({ id, materials }) => {
      const next = editLevel(`terrain:${id}:groundMaterials`, current =>
        setGroundMaterials(current, id, materials),
      )
      return summary(terrainOf(next, id))
    },
  }),
  defineAction({
    name: 'terrain.paint',
    title: 'actions.terrain.paint',
    description:
      'Paints a ground material’s weight (channel r, g, b or a) along points; the other channels are left alone. erase takes the weight away (Shift in the viewport). settings.groundMode paint (default; towards settings.weightTarget when settings.weightTargetUse), smooth (settings.smoothKernel), flatten (to the weight under the first point) or noise (settings.noiseMode, noiseScale): the sculpt tools with a paint layer for target. Saves the weights as a PNG under the terrain’s folder. One undo step.',
    input: z.object({
      id: z.string(),
      channel: GroundMaterialChannel,
      points: BrushPath,
      ...Brush,
      erase: z.boolean().optional(),
      settings: SculptSettings.partial().optional(),
    }),
    risk: 'edit',
    unavailable: noLevel,
    run: async ({ id, channel, points, radius, strength, falloff, erase, settings }) =>
      (await ops()).paintGround(id, {
        channel,
        dabs: dabsOf(points, radius),
        radius,
        amount: strength,
        falloff,
        ...(erase ? { erase } : {}),
        settings: { ...sculptSettingsOf(useSculptSettings.getState()), ...settings },
      }),
  }),
  defineAction({
    name: 'terrain.heightAt',
    title: 'actions.terrain.heightAt',
    description:
      'The terrain height (metres) at world x, z, sculpt included; null where no terrain is.',
    input: z.object({ x: z.number(), z: z.number() }),
    risk: 'read',
    unavailable: noLevelOpen,
    run: async ({ x, z: at }) => {
      const layers = layersOf(requireLevel())
      await loadHeightmaps(layers)
      return { height: terrainHeightAt(layers, editorTerrainFiles, x, at) }
    },
  }),
  defineAction({
    name: 'terrain.addScatter',
    title: 'actions.terrain.addScatter',
    description:
      'Adds a scatter layer: props placed by rules (density per m², spacing, scale, rotation, slope and altitude ranges) over a rectangle, following the terrain. assets are compiled models (manifest.json paths) with draw weights; with none, nothing is placed. rules.spacing is a grid cell holding one prop at most, so density changes nothing past 1 / spacing²; rules.slopeAlign runs from 0 (upright) to 100 (on the terrain’s normal); rules.randomTilt is ± degrees. category and collision are kept for AI Desktop Studio: this editor draws both categories alike and builds no body for a prop. Returns it.',
    input: z.object({
      name: z.string().optional(),
      origin: XZ.optional().describe('Min corner; absent, the first terrain’s or -10,-10'),
      size: Size.optional(),
      category: ScatterCategory.optional(),
      collision: z.boolean().optional(),
      assets: z.array(ScatterAsset).optional(),
      rules: ScatterRules.partial().optional(),
      seed: z.number().int().optional(),
      followRelief: ScatterFollowRelief.optional(),
    }),
    risk: 'edit',
    unavailable: noLevel,
    run: ({ rules, origin, size, ...input }) => {
      const terrain = layersOf(requireLevel()).find(
        (layer): layer is ReliefLayer => layer.kind === 'relief',
      )
      const layer = scatterLayer({
        id: newId('scatter'),
        ...input,
        origin: origin ?? terrain?.origin ?? { x: -10, z: -10 },
        size: size ?? terrain?.size ?? { x: 20, z: 20 },
        rules: { ...DEFAULT_SCATTER_RULES, ...rules },
      })
      editLevel(`terrain:add:${layer.id}`, current => addWorldLayer(current, layer))
      arm({ kind: 'scatter', id: layer.id })
      return summary(layer)
    },
  }),
  defineAction({
    name: 'terrain.updateScatter',
    title: 'actions.terrain.updateScatter',
    description:
      'Changes a scatter layer: name, enabled, locked, assets, rules (merged), seed (a new one re-rolls every prop), category (props or grass; grass never collides) and collision, both kept for AI Desktop Studio: this editor draws both categories alike and builds no body for a prop; followRelief (none leaves props where they stand when the relief changes; brush and layer both lay them back on it), origin, size.',
    input: z.object({
      id: z.string(),
      name: z.string().optional(),
      enabled: z.boolean().optional(),
      locked: z.boolean().optional(),
      assets: z.array(ScatterAsset).optional(),
      rules: ScatterRules.partial().optional(),
      seed: z.number().int().optional(),
      category: ScatterCategory.optional(),
      collision: z.boolean().optional(),
      followRelief: ScatterFollowRelief.optional(),
      origin: XZ.optional(),
      size: Size.optional(),
    }),
    risk: 'edit',
    unavailable: noLevel,
    run: ({ id, rules, ...patch }) => {
      const held = scatterOf(requireLevel(), id)
      const next = editLevel(
        `terrain:${id}:${Object.keys(patch).join(',')}:${rules ? 'rules' : ''}`,
        current =>
          patchScatter(current, id, {
            ...patch,
            ...(rules ? { rules: { ...held.rules, ...rules } } : {}),
          }),
      )
      return summary(scatterOf(next, id))
    },
  }),
  defineAction({
    name: 'terrain.setScatterMask',
    title: 'actions.terrain.setScatterMask',
    description:
      'Sets where a scatter layer places props: none (everywhere it covers), painted (paint it with terrain.paintScatterMask), height { min, max } metres or slope { min, max } degrees.',
    input: z.object({ id: z.string(), mask: Mask }),
    risk: 'edit',
    unavailable: noLevel,
    run: ({ id, mask }) => {
      const next = editLevel(`terrain:${id}:mask`, current =>
        patchScatter(current, id, { mask: maskOf(mask) }),
      )
      return summary(scatterOf(next, id))
    },
  }),
  defineAction({
    name: 'terrain.paintScatterMask',
    title: 'actions.terrain.paintScatterMask',
    description: 'Paints where a scatter layer places props, along points. One undo step.',
    input: z.object({ id: z.string(), points: BrushPath, ...Brush }),
    risk: 'edit',
    unavailable: noLevel,
    run: async ({ id, points, radius, strength, falloff }) =>
      (await ops()).paintScatterMaskStroke(
        id,
        { dabs: dabsOf(points, radius), radius, amount: strength, falloff },
        `terrain:${id}:mask:${newId('stroke')}`,
      ),
  }),
  defineAction({
    name: 'terrain.deriveScatterMask',
    title: 'actions.terrain.deriveScatterMask',
    description:
      'Builds a scatter layer’s painted mask from the ground weights of the terrain under it (one channel): props grow where that ground material was painted.',
    input: z.object({ id: z.string(), channel: GroundMaterialChannel.default('r') }),
    risk: 'edit',
    unavailable: noLevel,
    run: async ({ id, channel }) => summary(await (await ops()).deriveScatterMask(id, channel)),
  }),
  defineAction({
    name: 'terrain.scatterPoses',
    title: 'actions.terrain.scatterPoses',
    description:
      'Where a scatter layer places its props now (asset, position, scale, rotation in radians): the count and the first ones.',
    input: z.object({
      id: z.string(),
      limit: z.number().int().min(0).max(SCATTER_DRAW_CAP).default(50),
    }),
    risk: 'read',
    unavailable: noLevelOpen,
    run: async ({ id, limit }) => {
      const current = requireLevel()
      const layer: ScatterLayer = scatterOf(current, id)
      const layers = layersOf(current)
      await loadHeightmaps(layers)
      const view = currentTerrainView()
      if (!view) throw new Error('The scene viewport is not open')
      const poses = view.layers.scatter.poses(layer, layers)
      return { count: poses.length, poses: poses.slice(0, limit) }
    },
  }),
  defineAction({
    name: 'terrain.setBrush',
    title: 'actions.terrain.setBrush',
    description:
      'Picks the Landscape tool for a person to use, as the viewport’s tool column does: the brushes raise (Shift lowers), smooth, flatten, paint (an edit layer’s painted mask; Shift erases), paintGround (Shift erases), scatter (a scatter layer’s placement mask), erase, ramp (two presses lay its ends, then terrain.ramp), erosion, hydro, noise, region (paints the region every brush follows; Shift erases), copy (the copied relief shows as a gizmo the editor’s handles move, turn and scale; a press on the terrain moves it; terrain.paste pastes it), spline (a press picks, drags, inserts or adds a control point of the saved splines; Delete removes it; then terrain.applySplines), or the panel tools create, import, generate, resize, mirror (their settings show in the Landscape panel; terrain.setToolSettings sets the tools’ own). A brush with no layer of its kind armed takes the first one. Also the layer it works on ({ kind: relief, id, editId, materialChannel } or { kind: scatter, id }), active (false puts every tool down), radius, strength, falloff. Changes no document.',
    input: z.object({
      layer: ArmedWorld.optional(),
      tool: z
        .enum([
          'raise',
          'smooth',
          'flatten',
          'paint',
          'paintGround',
          'scatter',
          ...ExtraBrush.options,
          ...PanelTool.options,
        ])
        .optional(),
      active: z.boolean().optional(),
      radius: z.number().min(BRUSH.radius.min).max(BRUSH.radius.max).optional(),
      strength: z.number().min(BRUSH.amount.min).max(BRUSH.amount.max).optional(),
      falloff: z.number().min(BRUSH.falloff.min).max(BRUSH.falloff.max).optional(),
    }),
    risk: 'read',
    run: ({ layer, tool, active, radius, strength, falloff }) => {
      const held = litTool(useLandscapeStore.getState())
      useLandscapeStore.setState(state => {
        const armedWorld = layer === undefined ? state.armedWorld : layer
        const size = {
          sculptRadius: radius ?? state.sculptRadius,
          sculptAmount: strength ?? state.sculptAmount,
          sculptFalloff: falloff ?? state.sculptFalloff,
        }
        if (active === false) return { ...size, armedWorld, sculptMode: false, panelTool: null }
        if (tool === 'create' || tool === 'import')
          return { ...size, armedWorld, sculptMode: false, panelTool: tool }
        // Generate, Resize and Mirror rewrite a terrain, so they take one as the brushes do.
        if (tool === 'generate' || tool === 'resize' || tool === 'mirror')
          return {
            ...size,
            armedWorld: armedFor('raise', armedWorld),
            sculptMode: false,
            panelTool: tool,
          }
        if (tool === undefined) {
          // A layer of the other kind puts the lit brush down rather than turning it into
          // another: the scatter brush on a terrain would paint an edit layer's mask instead.
          const scatterBrush = state.sculptTool === 'paint' && state.armedWorld?.kind === 'scatter'
          const fits = !layer || scatterBrush === (layer.kind === 'scatter')
          return { ...size, armedWorld, sculptMode: (active ?? state.sculptMode) && fits }
        }
        return {
          ...size,
          armedWorld: armedFor(tool, armedWorld),
          sculptTool: tool === 'scatter' ? 'paint' : tool,
          sculptMode: active ?? state.sculptMode,
          panelTool: null,
        }
      })
      const brush = useLandscapeStore.getState()
      const lit = litTool(brush)
      // A tool coming to hand — named, or lit by this call — brings its section of the column
      // forward, on screen or not; sizing the brush leaves the section chosen in the menu alone.
      if (lit !== null && (tool !== undefined || lit !== held)) showToolSection('landscape', lit)
      return brush
    },
  }),
])

/**
 * The layer a brush works on: the armed one when it is of the brush's kind, else the first of
 * that kind, so a tool picked in the column works without a trip to the layer list first.
 */
function armedFor(
  tool: BrushTool | 'scatter',
  armed: z.infer<typeof ArmedWorld>,
): z.infer<typeof ArmedWorld> {
  const kind = tool === 'scatter' ? 'scatter' : 'relief'
  const open = useLevelStore.getState().level
  const layers = open ? layersOf(open) : []
  // An armed layer another level held (a project or a level opened since) arms nothing here.
  if (armed?.kind === kind && layers.some(one => one.id === armed.id)) return armed
  const first = layers.find(one => one.kind === kind)
  if (!first) return armed
  return first.kind === 'scatter'
    ? { kind: 'scatter', id: first.id }
    : { kind: 'relief', id: first.id, editId: null }
}

/** Decodes every terrain's heightmap first: the readers below sample them synchronously. */
async function loadHeightmaps(layers: readonly WorldLayerT[]): Promise<void> {
  await Promise.allSettled(
    layers.flatMap(layer =>
      layer.kind === 'relief' ? [editorTerrainFiles.loadHeightmap(layer.heightmap.assetId)] : [],
    ),
  )
}
