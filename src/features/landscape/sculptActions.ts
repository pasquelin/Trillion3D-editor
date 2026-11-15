import { z } from 'zod'
import { defineAction, ofModule, type ActionDef } from '@/core/actions/registry'
import { currentTerrainView } from '@/engine/terrainViewRegistry'
import type { ReliefLayer } from '@/model/world'
import { layersOf } from '@/model/worldEdits'
import { terrainHeightAt } from '@/runtime/scatterSurface'
import { noLevel, requireLevel } from '@/stores/level'
// The file writers and the resampling load at their first use (`import()` in the runs below), out
// of the boot bundle.
import { HeightmapExportContent, HeightmapExportFormat } from './heightmapOptions'
import {
  MirrorOperation,
  PasteMode,
  RampEnd,
  SculptSettings,
  sculptSettingsOf,
  useSculptSettings,
} from './sculptSettings'
import { clearRegion, gizmoOn, useRegionStore, type PasteGizmo } from './region'
import { editorTerrainFiles, resolutionOf } from './terrainProject'

/** The terrain runners, read when an action first runs: the catalogue needs only the schemas. */
const ops = () => import('./terrainOps')

/**
 * The sculpt tools AI Desktop Studio lacks, as actions: their settings, and the two that run
 * once rather than along a stroke (Ramp, Mirror). The brushes themselves are `terrain.sculpt`.
 */

const End = z
  .object({
    x: z.number(),
    z: z.number(),
    y: z.number().optional().describe('Height in metres; absent, the terrain’s height there'),
  })
  .describe('One end of the ramp, world metres')

const Gizmo = z.object({
  x: z.number().optional().describe('World x of the gizmo’s centre'),
  z: z.number().optional().describe('World z of the gizmo’s centre'),
  y: z.number().optional().describe('World height the copy’s lowest point lands at'),
  rotation: z.number().optional().describe('Degrees about the vertical'),
  scale: z
    .object({ x: z.number(), z: z.number() })
    .optional()
    .describe('The copy’s footprint stretched along its own x and z; negative mirrors'),
  heightScale: z.number().optional().describe('Its heights stretched above its lowest point'),
})

/** The session's gizmo with these fields changed; refused while nothing is copied. */
function gizmoWith(patch: z.infer<typeof Gizmo>): PasteGizmo {
  const { clip, gizmo } = useRegionStore.getState()
  if (!clip) throw new Error('Nothing is copied: paint a region, then call terrain.copyRegion')
  const held = gizmo ?? gizmoOn(clip)
  return {
    x: patch.x ?? held.x,
    z: patch.z ?? held.z,
    y: patch.y ?? held.y,
    yaw: patch.rotation ?? held.yaw,
    scale: patch.scale ?? held.scale,
    heightScale: patch.heightScale ?? held.heightScale,
  }
}

/** Every one the terrain's (`ofModule`): refused while the project switches it off. */
export const SCULPT_ACTIONS: ActionDef[] = ofModule('terrain', [
  defineAction({
    name: 'terrain.grow',
    title: 'actions.terrain.grow',
    description:
      'Adds whole components to a terrain along its sides, or removes them with negative counts: minusX, plusX, minusZ, plusZ components each. New ground repeats the edge it grows from; edit layers, painted masks and ground paint stay where they were in the world; the origin moves when −X or −Z grows. Refused while the sculpting or the placement is locked, or past 2049 samples a side. One undo step.',
    input: z.object({
      id: z.string(),
      minusX: z.number().int().optional(),
      plusX: z.number().int().optional(),
      minusZ: z.number().int().optional(),
      plusZ: z.number().int().optional(),
    }),
    risk: 'edit',
    unavailable: noLevel,
    run: async ({ id, ...edges }) => {
      const { growTerrain } = await import('./terrainResize')
      return summaryOf(await growTerrain(id, edges))
    },
  }),
  defineAction({
    name: 'terrain.resample',
    title: 'actions.terrain.resample',
    description:
      'Changes the component size by resampling: a terrain’s heightmap, edit layers and painted masks resampled to components {x, z} of grain quads (16, 32, 64, 128 or 256), its extent kept. With grain alone and the same samples a side, the edit layers are only cut anew into the new components (terrain.update grain refuses that while they hold sculpt). One undo step.',
    input: z.object({
      id: z.string(),
      grain: z.number().int().optional(),
      components: z.object({ x: z.number().int().min(1), z: z.number().int().min(1) }).optional(),
    }),
    risk: 'edit',
    unavailable: noLevel,
    run: async ({ id, grain, components }) => {
      const { resampleTerrain } = await import('./terrainResize')
      return summaryOf(
        await resampleTerrain(id, {
          ...(grain ? { grain } : {}),
          ...(components ? { components } : {}),
        }),
      )
    },
  }),
  defineAction({
    name: 'terrain.clearRegion',
    title: 'actions.terrain.clearRegion',
    description:
      'Clears the region painted with terrain.sculpt tool region: brushes work everywhere again. Changes no document.',
    input: z.object({}),
    risk: 'read',
    run: () => {
      const held = useRegionStore.getState().region
      clearRegion()
      if (held) currentTerrainView()?.layers.terrain.retint(held.terrainId)
      return { cleared: held !== null }
    },
  }),
  defineAction({
    name: 'terrain.copyRegion',
    title: 'actions.terrain.copyRegion',
    description:
      'Copies the relief under the region of a terrain (painted with terrain.sculpt tool region) into the paste gizmo: its world heights and how strongly each sample was selected, cut to the region’s bounds. The paste gizmo is set on it (its centre, at its lowest height, unturned, unstretched); move it with terrain.setPasteGizmo and paste with terrain.paste. Returns the samples copied and the gizmo.',
    input: z.object({ id: z.string() }),
    risk: 'read',
    unavailable: noLevel,
    run: async ({ id }) => (await ops()).copyRegion(id),
  }),
  defineAction({
    name: 'terrain.setPasteGizmo',
    title: 'actions.terrain.setPasteGizmo',
    description:
      'Moves, turns and stretches the gizmo the copied relief is pasted with, as its handles do in the viewport with the Copy tool: x, z its centre; y the world height the copy’s lowest point lands at; rotation degrees about the vertical; scale its footprint along its own x and z (negative mirrors); heightScale its heights above that lowest point. terrain.copyRegion sets it where the copy was taken. Only the fields given change. Changes no document; returns the gizmo.',
    input: Gizmo,
    risk: 'read',
    run: patch => {
      const gizmo = gizmoWith(patch)
      useRegionStore.setState({ gizmo })
      return gizmo
    },
  }),
  defineAction({
    name: 'terrain.paste',
    title: 'actions.terrain.paste',
    description:
      'Pastes the relief terrain.copyRegion copied into an edit layer of a terrain (editId, or the first enabled unlocked one), where the paste gizmo stands — or at x, z, y, rotation, scale, heightScale given here, which move the gizmo too (see terrain.setPasteGizmo): mode both replaces, raise only fills, lower only cuts (default the session’s pasteMode); offset raises it that many metres more; read between its samples and blended by how strongly the region held each. One undo step.',
    input: Gizmo.extend({
      id: z.string(),
      editId: z.string().optional(),
      mode: PasteMode.optional(),
      offset: z.number().optional(),
    }),
    risk: 'edit',
    unavailable: noLevel,
    run: async ({ id, editId, mode, offset, ...patch }) => {
      const placed = gizmoWith(patch)
      useRegionStore.setState({ gizmo: placed })
      const gizmo = offset ? { ...placed, y: placed.y + offset } : placed
      const pasteMode = mode ?? useSculptSettings.getState().pasteMode
      return (await ops()).pasteTerrain(id, editId, gizmo, pasteMode)
    },
  }),
  defineAction({
    name: 'terrain.exportHeightmap',
    title: 'actions.terrain.exportHeightmap',
    description:
      'Writes a terrain’s relief as a file of the project: format exr (float, exact), png (16-bit greyscale) or raw (.r16, 16-bit little-endian), for World Machine, Gaea, other terrain tools or AI Desktop Studio. content combined (the relief as drawn, edit layers included; default), base (the heightmap alone) or edit (what the edit layer editId adds to the relief, its alpha and mask included: OpenEXR keeps the offsets, 1 being the terrain’s elevation span; 16 bits centre 0 on half grey). A 16-bit file maps the terrain’s elevation to 0..65535, clipping what edit layers pushed past it; fitRange stretches it over the heights (or offsets) reached instead. path defaults to Terrain/<terrain folder>/<name>-<content or edit layer>.<ext>. Returns the path, the world heights (for an edit layer, the offsets) the file’s 0 and 1 stand for, and how many samples were clipped.',
    input: z.object({
      id: z.string(),
      format: HeightmapExportFormat.default('png'),
      content: HeightmapExportContent.optional(),
      editId: z.string().optional().describe('With content edit: the edit layer written'),
      fitRange: z.boolean().optional(),
      path: z.string().optional().describe('Project path to write; absent, beside the terrain'),
    }),
    risk: 'files',
    unavailable: noLevel,
    run: async ({ id, ...input }) => {
      const { exportHeightmap } = await import('./heightmapTransfer')
      return exportHeightmap({ terrainId: id, ...input })
    },
  }),
  defineAction({
    name: 'terrain.setToolSettings',
    title: 'actions.terrain.setToolSettings',
    description:
      'Sets the Landscape tools’ own settings (the Landscape panel shows the lit tool’s): falloffShape of the brush, clay (Sculpt), smoothKernel / smoothDetail / smoothDetailScale (Smooth), flattenMode / flattenUseTarget / flattenTarget / flattenShowPreview / flattenPickPerDab / flattenSlope / terraceInterval / terraceSmooth, noiseMode / noiseScale, erosion* (thermal erosion; erosionUseLayerHardness reads the paint layers’ hardness), hydro* (hydraulic erosion; hydroDetail filters it), rampWidth / rampSideFalloff, mirrorOperation / mirrorPoint / mirrorSmoothing, pasteMode; and rampEnds, the 0 to 2 ends the Ramp tool shows in the viewport (two presses lay them, a drag moves one; [] clears them). Only the fields given change. Changes no document; returns every setting and the ramp’s ends.',
    input: SculptSettings.partial().extend({
      rampEnds: z.array(RampEnd).max(2).optional(),
    }),
    risk: 'read',
    run: patch => {
      useSculptSettings.setState(patch)
      const state = useSculptSettings.getState()
      return { ...sculptSettingsOf(state), rampEnds: state.rampEnds }
    },
  }),
  defineAction({
    name: 'terrain.pickFlattenTarget',
    title: 'actions.terrain.pickFlattenTarget',
    description:
      'Flatten’s eyedropper: takes the terrain’s height at world x, z (sculpt included) as Flatten’s target height and turns flattenUseTarget on, as a press with the eyedropper does. Changes no document; returns the target, or refuses where no terrain is.',
    input: z.object({ x: z.number(), z: z.number() }),
    risk: 'read',
    unavailable: noLevel,
    run: async ({ x, z: at }) => {
      const layers = layersOf(requireLevel())
      await Promise.allSettled(
        layers.flatMap(layer =>
          layer.kind === 'relief'
            ? [editorTerrainFiles.loadHeightmap(layer.heightmap.assetId)]
            : [],
        ),
      )
      const height = terrainHeightAt(layers, editorTerrainFiles, x, at)
      if (height === null) throw new Error(`No terrain lies at ${x}, ${at}`)
      const flattenTarget = Number(height.toFixed(3))
      useSculptSettings.setState({ flattenTarget, flattenUseTarget: true, eyedropper: false })
      return { flattenTarget, flattenUseTarget: true }
    },
  }),
  defineAction({
    name: 'terrain.ramp',
    title: 'actions.terrain.ramp',
    description:
      'Lays a straight ramp on a terrain from one end to the other, into an edit layer (editId, or the first enabled unlocked one), as the Ramp tool does: width metres across (default the session’s rampWidth, 20), its sides blended into the ground over sideFalloff of the half-width (0.4). Each end’s height is the terrain’s there unless y is given. One undo step.',
    input: z.object({
      id: z.string(),
      editId: z.string().optional(),
      from: End,
      to: End,
      width: z.number().min(0.1).optional(),
      sideFalloff: z.number().min(0).max(1).optional(),
    }),
    risk: 'edit',
    unavailable: noLevel,
    run: async ({ id, editId, from, to, width, sideFalloff }) => {
      const session = useSculptSettings.getState()
      return (await ops()).rampTerrain(
        id,
        editId,
        { from, to },
        {
          width: width ?? session.rampWidth,
          sideFalloff: sideFalloff ?? session.rampSideFalloff,
        },
      )
    },
  }),
  defineAction({
    name: 'terrain.mirror',
    title: 'actions.terrain.mirror',
    description:
      'Copies one half of a terrain onto the other across a line, into an edit layer (editId, or the first enabled unlocked one), as the Mirror tool does: operation minusXToPlusX (the −X half copied, flipped, onto +X), plusXToMinusX, minusZToPlusZ, plusZToMinusZ, or rotate… (turned half a turn instead of flipped, for two-player maps). point is the world X (or Z) of the line; absent, the middle. smoothing blends that many samples each side of the line. One undo step.',
    input: z.object({
      id: z.string(),
      editId: z.string().optional(),
      operation: MirrorOperation.optional(),
      point: z.number().nullable().optional(),
      smoothing: z.number().int().min(0).max(64).optional(),
    }),
    risk: 'edit',
    unavailable: noLevel,
    run: async ({ id, editId, operation, point, smoothing }) => {
      const session = useSculptSettings.getState()
      return (await ops()).mirrorTerrain(id, editId, {
        operation: operation ?? session.mirrorOperation,
        point: point === undefined ? session.mirrorPoint : point,
        smoothing: smoothing ?? session.mirrorSmoothing,
      })
    },
  }),
])

/** A terrain as these actions answer it: where it lies and how it is cut, not its packed deltas. */
function summaryOf(terrain: ReliefLayer) {
  return {
    id: terrain.id,
    origin: terrain.origin,
    size: terrain.size,
    grain: terrain.grain,
    resolution: resolutionOf(terrain),
    heightmap: terrain.heightmap.assetId,
  }
}
