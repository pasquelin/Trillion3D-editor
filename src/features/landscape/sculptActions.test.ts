import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { actionNamed, registerActions, runAction } from '@/core/actions/registry'
import { emptyLevel } from '@/model/factory'
import { layersOf, terrainOf } from '@/model/worldEdits'
import { encodePng } from '@/shared/domain/png'
import { openLevel, requireLevel, undoLevel, useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { TERRAIN_ACTIONS } from './actions'
import { LAYER_INFO_ACTIONS } from './layerInfoActions'
import { parseLevel } from '@/model/level'
import { stepped } from './brushKeys'
import { flatTerrain, heightAt } from './landscape-fixtures'
import { litTool, useLandscapeStore } from './landscapeStore'
import { clearRegion, regionReader, useRegionStore } from './region'
import { SCULPT_ACTIONS } from './sculptActions'
import { DEFAULT_SCULPT_SETTINGS, useSculptSettings } from './sculptSettings'
import { editorTerrainFiles } from './terrainProject'

beforeAll(() => {
  if (!actionNamed('terrain.setBrush')) registerActions(TERRAIN_ACTIONS)
  if (!actionNamed('terrain.ramp')) registerActions(SCULPT_ACTIONS)
  if (!actionNamed('terrain.setLayerInfo')) registerActions(LAYER_INFO_ACTIONS)
})

beforeEach(() => {
  clearRegion()
  useProjectStore.setState({ fs: memoryFileSystem() })
  editorTerrainFiles.clear()
  openLevel('Scenes/Main.scene.json', emptyLevel('Main'))
  useSculptSettings.setState({ ...DEFAULT_SCULPT_SETTINGS, rampEnds: [], eyedropper: false })
  useLandscapeStore.setState({ armedWorld: null, sculptMode: false, panelTool: null })
})

describe('the extra sculpt tools as actions', () => {
  it('sets a tool’s settings and the ramp’s ends, and reads them all back', async () => {
    const result = await runAction('terrain.setToolSettings', {
      flattenMode: 'terrace',
      rampEnds: [{ x: 1, z: 2, y: 3 }],
    })

    expect(result.ok && result.data).toMatchObject({
      flattenMode: 'terrace',
      noiseScale: DEFAULT_SCULPT_SETTINGS.noiseScale,
      rampEnds: [{ x: 1, z: 2, y: 3 }],
    })
    expect((await runAction('terrain.setToolSettings', { smoothKernel: 0 })).ok).toBe(false)
  })

  it('lights the new brushes and the Mirror in the column, each taking a terrain', async () => {
    await flatTerrain()
    for (const tool of ['erase', 'ramp', 'erosion', 'hydro', 'noise', 'mirror']) {
      await runAction('terrain.setBrush', { tool, active: true })
      expect(litTool(useLandscapeStore.getState())).toBe(tool)
      expect(useLandscapeStore.getState().armedWorld?.kind).toBe('relief')
    }
  })

  it('arms the level’s terrain when the armed one belonged to a level since closed', async () => {
    const id = await flatTerrain()
    useLandscapeStore.setState({ armedWorld: { kind: 'relief', id: 'gone', editId: null } })
    await runAction('terrain.setBrush', { tool: 'noise', active: true })
    expect(useLandscapeStore.getState().armedWorld).toMatchObject({ kind: 'relief', id })
  })

  it('raises with Sculpt, then Erase takes the edit layer back to the ground, one undo each', async () => {
    const id = await flatTerrain()
    const stroke = { id, points: [[0, 0]], radius: 3, strength: 0.2, falloff: 0 }
    await runAction('terrain.sculpt', { ...stroke, tool: 'raise' })
    expect(await heightAt(id, 0, 0)).toBeCloseTo(2)

    await runAction('terrain.sculpt', { ...stroke, tool: 'erase', strength: 1 })
    expect(await heightAt(id, 0, 0)).toBeCloseTo(0)
    undoLevel()
    expect(await heightAt(id, 0, 0)).toBeCloseTo(2)
  })

  it('keeps a stroke made of many calls exact when one is undone between them', async () => {
    const id = await flatTerrain()
    const dab = (x: number) =>
      runAction('terrain.sculpt', {
        id,
        tool: 'raise',
        points: [[x, 0]],
        radius: 2,
        strength: 0.1,
        falloff: 0,
      })
    await dab(0)
    await dab(8)
    undoLevel()
    await dab(-8)
    expect(await heightAt(id, 0, 0)).toBeCloseTo(1)
    expect(await heightAt(id, 8, 0)).toBeCloseTo(0)
    expect(await heightAt(id, -8, 0)).toBeCloseTo(1)
  })

  it('runs noise, erosion and hydro through terrain.sculpt, with settings for this call', async () => {
    const id = await flatTerrain()
    await runAction('terrain.sculpt', {
      id,
      tool: 'raise',
      points: [[0, 0]],
      radius: 4,
      strength: 0.5,
      falloff: 0,
    })
    for (const tool of ['noise', 'erosion', 'hydro']) {
      const result = await runAction('terrain.sculpt', {
        id,
        tool,
        points: [[0, 0]],
        radius: 8,
        strength: 1,
        falloff: 0.3,
        settings: { noiseMode: 'add', erosionThreshold: 8, hydroRainMode: 'positive' },
      })
      expect(result.ok && result.data).toMatchObject({ dabs: 1 })
      expect(result.ok && Number(Reflect.get(Object(result.data), 'chunks'))).toBeGreaterThan(0)
    }
    expect(useSculptSettings.getState().noiseMode).toBe('both')
  })

  it('flattens to a terrace with flattenMode set for the call', async () => {
    const id = await flatTerrain()
    await runAction('terrain.sculpt', {
      id,
      tool: 'raise',
      points: [[0, 0]],
      radius: 6,
      strength: 0.37,
      falloff: 0,
    })
    await runAction('terrain.sculpt', {
      id,
      tool: 'flatten',
      points: [[0, 0]],
      radius: 6,
      strength: 1,
      falloff: 0,
      settings: { flattenMode: 'interval', terraceInterval: 2 },
    })
    // 3.7 m snaps to the nearest 2 m step.
    expect(await heightAt(id, 0, 0)).toBeCloseTo(4, 4)
  })

  it('lays a ramp between two ends, heights read from the terrain when none is given', async () => {
    const id = await flatTerrain()
    const result = await runAction('terrain.ramp', {
      id,
      from: { x: -10, z: 0, y: 0 },
      to: { x: 10, z: 0, y: 6 },
      width: 6,
    })
    expect(result.ok).toBe(true)
    expect(await heightAt(id, 0, 0)).toBeCloseTo(3, 1)
    expect(await heightAt(id, 0, 10)).toBe(0)
    undoLevel()
    expect(await heightAt(id, 0, 0)).toBe(0)
  })

  it('mirrors the −X half onto +X across the middle', async () => {
    const id = await flatTerrain()
    await runAction('terrain.sculpt', {
      id,
      tool: 'raise',
      points: [[-8, 4]],
      radius: 3,
      strength: 0.3,
      falloff: 0.5,
    })
    const result = await runAction('terrain.mirror', { id, operation: 'minusXToPlusX' })
    expect(result.ok && result.data).toMatchObject({ line: 0 })
    expect(await heightAt(id, 8, 4)).toBeCloseTo(await heightAt(id, -8, 4), 4)
    expect(await heightAt(id, 8, 4)).toBeGreaterThan(1)
  })
})

describe('the brush keys', () => {
  it('step by 5 %, never less than the slider’s step, inside the bounds', () => {
    expect(stepped(2, true, 0.1, { min: 0.1, max: 50 })).toBe(2.1)
    expect(stepped(40, true, 0.1, { min: 0.1, max: 50 })).toBe(42)
    expect(stepped(49, true, 0.1, { min: 0.1, max: 50 })).toBe(50)
    expect(stepped(0.1, true, 0.05, { min: 0.01, max: 1 })).toBe(0.15)
    expect(stepped(0.05, false, 0.05, { min: 0.01, max: 1 })).toBe(0.01)
  })
})

describe('the sculpt tools on the ground weights', () => {
  const channelAt = async (id: string, x: number, z: number) => {
    const terrain = terrainOf(requireLevel(), id)
    const paint = await editorTerrainFiles.loadGroundPaint(terrain.groundWeights?.assetId ?? '')
    const px = Math.round(((x - terrain.origin.x) / terrain.size.x) * (paint.width - 1))
    const pz = Math.round(((z - terrain.origin.z) / terrain.size.z) * (paint.height - 1))
    return paint.pixels[(pz * paint.width + px) * 4 + 1] ?? 0
  }
  const paint = (id: string, x: number, extra: Record<string, unknown>) =>
    runAction('terrain.paint', {
      id,
      channel: 'g',
      points: [[x, 0]],
      radius: 3,
      strength: 1,
      falloff: 0,
      ...extra,
    })

  it('paints towards a target value, and Shift takes the layer away', async () => {
    const id = await flatTerrain()
    await paint(id, 0, { settings: { weightTargetUse: true, weightTarget: 0.4 } })
    expect(await channelAt(id, 0, 0)).toBe(102)
    await paint(id, 0, { erase: true })
    expect(await channelAt(id, 0, 0)).toBe(0)
  })

  it('smooths, flattens and adds noise to one layer’s weights', async () => {
    const id = await flatTerrain()
    await paint(id, -2, {})
    await paint(id, 4, { settings: { groundMode: 'smooth', smoothKernel: 3 } })
    const edge = await channelAt(id, 1.1, 0)
    expect(edge).toBeGreaterThan(0)
    expect(edge).toBeLessThan(255)
    await paint(id, -2, { settings: { groundMode: 'flatten' } })
    expect(await channelAt(id, -1, 0)).toBe(255)
    await paint(id, 8, { settings: { groundMode: 'noise', noiseMode: 'add', noiseScale: 4 } })
    expect(await channelAt(id, 8, 1)).toBeGreaterThan(0)
  })
})

describe('the brush types', () => {
  /** A 4 × 4 picture, white on its left half, black on its right. */
  const halfWhite = () => {
    const pixels = new Uint8ClampedArray(4 * 4 * 4)
    for (let at = 0; at < 16; at++) {
      const white = at % 4 < 2 ? 255 : 0
      pixels.set([white, white, white, 255], at * 4)
    }
    return encodePng({ width: 4, height: 4, pixels })
  }
  const raise = (id: string, settings: Record<string, unknown>) =>
    runAction('terrain.sculpt', {
      id,
      tool: 'raise',
      points: [[0, 0]],
      radius: 4,
      strength: 0.1,
      falloff: 0,
      settings,
    })

  it('raises under the white of an alpha brush’s image only', async () => {
    const id = await flatTerrain()
    await useProjectStore.getState().fs?.write('Images/half.png', halfWhite())
    const result = await raise(id, {
      brushKind: 'alpha',
      brushImage: 'Images/half.png',
      brushAutoRotate: false,
    })
    expect(result.ok).toBe(true)
    expect(await heightAt(id, -2, 0)).toBeCloseTo(1)
    expect(await heightAt(id, 2.5, 0)).toBeCloseTo(0)
    expect(await heightAt(id, -2, 6)).toBe(0)
  })

  it('refuses an alpha brush with no image, and raises whole components with the component brush', async () => {
    const id = await flatTerrain()
    expect((await raise(id, { brushKind: 'pattern', brushImage: null })).ok).toBe(false)
    await raise(id, { brushKind: 'component', componentSize: 1 })
    // 65 samples at grain 64 is one component: all of it rises, its corners too.
    expect(await heightAt(id, -16, -16)).toBeCloseTo(1)
    expect(await heightAt(id, 16, 16)).toBeCloseTo(1)
  })
})

describe('the region and its copy', () => {
  const brush = (id: string, tool: string, x: number, extra: Record<string, unknown> = {}) =>
    runAction('terrain.sculpt', {
      id,
      tool,
      points: [[x, 0]],
      radius: 3,
      strength: tool === 'raise' ? 0.1 : 1,
      falloff: 0,
      ...extra,
    })

  it('protects what the region covers with the negative mask, and exposes it otherwise', async () => {
    const id = await flatTerrain()
    await brush(id, 'region', 0)
    await brush(id, 'raise', 0)
    expect(await heightAt(id, 0, 0)).toBeCloseTo(0)
    await brush(id, 'raise', 0, { settings: { negativeRegion: false } })
    expect(await heightAt(id, 0, 0)).toBeCloseTo(1)
    await runAction('terrain.clearRegion', {})
    await brush(id, 'raise', 0)
    expect(await heightAt(id, 0, 0)).toBeCloseTo(2)
  })

  it('copies the relief under the region and pastes it elsewhere, one undo step', async () => {
    const id = await flatTerrain()
    await brush(id, 'raise', -8, { settings: { useRegion: false } })
    await brush(id, 'region', -8)
    expect(await runAction('terrain.copyRegion', { id })).toMatchObject({ ok: true })
    const pasted = await runAction('terrain.paste', { id, x: 8, z: 0 })
    expect(pasted.ok).toBe(true)
    expect(await heightAt(id, 8, 0)).toBeCloseTo(await heightAt(id, -8, 0), 3)
    undoLevel()
    expect(await heightAt(id, 8, 0)).toBeCloseTo(0)
  })

  it('pastes with the gizmo where it was moved, raised and turned', async () => {
    const id = await flatTerrain()
    await brush(id, 'raise', -8, { settings: { useRegion: false } })
    await brush(id, 'region', -8)
    expect((await runAction('terrain.copyRegion', { id })).ok).toBe(true)
    // The gizmo starts on the copy, at its lowest point: the raised disk's 1 m.
    const start = useRegionStore.getState().gizmo
    expect(start).toMatchObject({ x: -8, z: 0, yaw: 0 })
    expect(start?.y).toBeCloseTo(1, 4)
    const placed = await runAction('terrain.setPasteGizmo', { x: 0, z: 8, y: 3, rotation: 90 })
    expect(placed.ok).toBe(true)
    expect(useRegionStore.getState().gizmo).toMatchObject({ x: 0, z: 8, y: 3, yaw: 90 })
    expect((await runAction('terrain.paste', { id })).ok).toBe(true)
    expect(await heightAt(id, 0, 8)).toBeCloseTo((await heightAt(id, -8, 0)) + 2, 3)
    expect(await heightAt(id, 8, 0)).toBeCloseTo(0)
  })

  it('refuses to place the gizmo while nothing is copied', async () => {
    useRegionStore.setState({ clip: null, gizmo: null })
    expect((await runAction('terrain.setPasteGizmo', { x: 1 })).ok).toBe(false)
  })

  it('is dropped by a resample, as a new landscape holds none: no brush or Copy reads it sheared', async () => {
    const id = await flatTerrain()
    await brush(id, 'region', 0)
    expect((await runAction('terrain.resample', { id, components: { x: 2, z: 2 } })).ok).toBe(true)
    // What the tint reads.
    expect(regionReader(id, 129, 129)).toBeNull()
    // Read 65 wide on 129 samples a side, the region would hold nothing at the centre.
    await brush(id, 'raise', 0, { settings: { negativeRegion: false } })
    expect(await heightAt(id, 0, 0)).toBeCloseTo(1)
    expect((await runAction('terrain.copyRegion', { id })).ok).toBe(false)
  })

  it('stays where it was in the world when components are added to the terrain', async () => {
    const id = await flatTerrain()
    await brush(id, 'region', 8)
    // The editor's view tints the new heightmap as the level changes, before the action returns.
    const retint = useLevelStore.subscribe(({ level }) => {
      const held = level?.world?.layers.find(layer => layer.id === id)
      const samples =
        held?.kind === 'relief' && editorTerrainFiles.heightmap(held.heightmap.assetId)
      if (samples) regionReader(id, samples.width, samples.height)
    })
    const grown = await runAction('terrain.grow', { id, minusZ: 1 })
    retint()
    expect(grown.ok).toBe(true)
    for (const x of [8, -8]) await brush(id, 'raise', x, { settings: { negativeRegion: false } })
    expect(await heightAt(id, 8, 0)).toBeCloseTo(1)
    expect(await heightAt(id, -8, 0)).toBeCloseTo(0)
  })
})

describe('components added, removed and resized', () => {
  const raise = (id: string, x: number, z: number) =>
    runAction('terrain.sculpt', {
      id,
      tool: 'raise',
      points: [[x, z]],
      radius: 3,
      strength: 0.2,
      falloff: 0,
    })

  it('grows a terrain on its −X side, the sculpt staying where it was in the world', async () => {
    const created = await runAction('terrain.create', {
      components: { x: 2, z: 1 },
      grain: 32,
      quad: 0.5,
    })
    if (!created.ok) throw new Error(created.error)
    const id = layersOf(requireLevel())[0]?.id ?? ''
    await raise(id, 4, 0)
    const before = await heightAt(id, 4, 0)
    const grown = await runAction('terrain.grow', { id, minusX: 1, plusZ: 1 })
    expect(grown.ok && grown.data).toMatchObject({
      size: { x: 48, z: 32 },
      resolution: { x: 97, z: 65 },
    })
    expect(terrainOf(requireLevel(), id).origin.x).toBe(-32)
    expect(await heightAt(id, 4, 0)).toBeCloseTo(before, 5)
    expect((await runAction('terrain.grow', { id, minusX: -3 })).ok).toBe(false)
    undoLevel()
    expect(terrainOf(requireLevel(), id).origin.x).toBe(-16)
  })

  it('resamples a sculpted terrain to other components, keeping its extent and its shape', async () => {
    const id = await flatTerrain()
    await raise(id, 0, 0)
    const result = await runAction('terrain.resample', {
      id,
      grain: 32,
      components: { x: 4, z: 4 },
    })
    expect(result.ok && result.data).toMatchObject({ grain: 32, resolution: { x: 129, z: 129 } })
    expect(terrainOf(requireLevel(), id).size).toEqual({ x: 32, z: 32 })
    expect(await heightAt(id, 0, 0)).toBeCloseTo(2, 3)
    expect(await heightAt(id, 10, 10)).toBeCloseTo(0, 5)
  })
})

describe('Flatten’s eyedropper, Detail Smooth and the Layer Infos', () => {
  const raiseAt = (id: string, x: number) =>
    runAction('terrain.sculpt', {
      id,
      tool: 'raise',
      points: [[x, 0]],
      radius: 3,
      strength: 0.3,
      falloff: 0,
    })

  it('takes the terrain’s height under a point as Flatten’s target', async () => {
    const id = await flatTerrain()
    await raiseAt(id, 4)
    useSculptSettings.setState({ eyedropper: true })
    const picked = await runAction('terrain.pickFlattenTarget', { x: 4, z: 0 })
    expect(picked.ok && picked.data).toMatchObject({ flattenTarget: 3, flattenUseTarget: true })
    expect(useSculptSettings.getState()).toMatchObject({ flattenTarget: 3, eyedropper: false })
    expect((await runAction('terrain.pickFlattenTarget', { x: 99, z: 0 })).ok).toBe(false)
  })

  it('smooths with the detail filter when smoothDetail is on', async () => {
    const id = await flatTerrain()
    await raiseAt(id, 0)
    const before = await heightAt(id, 3, 0)
    await runAction('terrain.sculpt', {
      id,
      tool: 'smooth',
      points: [[0, 0]],
      radius: 6,
      strength: 1,
      falloff: 0,
      settings: { smoothDetail: true, smoothDetailScale: 0.8 },
    })
    expect(await heightAt(id, 3, 0)).not.toBeCloseTo(before, 3)
  })

  it('keeps a paint layer’s Layer Info in the scene, undoably, and reads it underfoot', async () => {
    const id = await flatTerrain()
    await runAction('terrain.setGroundMaterials', {
      id,
      materials: [{ albedo: { assetId: 'Textures/grass.png' }, normal: null, channel: 'r' }],
    })
    const set = await runAction('terrain.setLayerInfo', {
      id,
      channel: 'r',
      physicalMaterial: ' Grass ',
      hardness: 0.5,
    })
    expect(set.ok && set.data).toMatchObject({ physicalMaterial: 'Grass', hardness: 0.5 })
    const under = await runAction('terrain.surfaceAt', { x: 0, z: 0 })
    expect(under.ok && under.data).toMatchObject({
      surface: { layer: 'r', physicalMaterial: 'Grass', weight: 1 },
    })
    const off = await runAction('terrain.surfaceAt', { x: 99, z: 0 })
    expect(off.ok && off.data).toEqual({ surface: null })
    undoLevel()
    expect(
      requireLevel().landscape?.layerInfos.find(info => info.channel === 'r')?.hardness,
    ).not.toBe(0.5)
  })

  it('makes a paint layer a mask, kept in the scene, which is never the ground underfoot', async () => {
    const id = await flatTerrain()
    await runAction('terrain.setGroundMaterials', {
      id,
      materials: [
        { albedo: { assetId: 'Textures/grass.png' }, normal: null, channel: 'r' },
        { albedo: { assetId: 'Textures/mown.png' }, normal: null, channel: 'g' },
      ],
    })
    const set = await runAction('terrain.setLayerInfo', {
      id,
      channel: 'r',
      mask: true,
      physicalMaterial: 'Grass',
    })
    expect(set.ok && set.data).toMatchObject({ mask: true, physicalMaterial: 'Grass' })
    // Nothing painted: the first layer drawn, the second, takes the ground.
    const under = await runAction('terrain.surfaceAt', { x: 0, z: 0 })
    expect(under.ok && under.data).toMatchObject({ surface: { layer: 'g' } })
    // Saved and opened again, a mask still.
    const read = parseLevel(JSON.parse(JSON.stringify(requireLevel())))
    expect(read.ok && read.level.landscape?.layerInfos.find(one => one.channel === 'r')?.mask).toBe(
      true,
    )
  })

  it('erodes a hard paint layer less with erosionUseLayerHardness', async () => {
    const eroded = async (hard: boolean) => {
      const id = await flatTerrain()
      await runAction('terrain.setGroundMaterials', {
        id,
        materials: [{ albedo: { assetId: 'Textures/rock.png' }, normal: null, channel: 'r' }],
      })
      await runAction('terrain.setLayerInfo', { id, channel: 'r', hardness: hard ? 1 : 0 })
      await raiseAt(id, 0)
      const top = await heightAt(id, 2.5, 0)
      await runAction('terrain.sculpt', {
        id,
        tool: 'erosion',
        points: [[2.5, 0]],
        radius: 4,
        strength: 1,
        falloff: 0,
        settings: { erosionUseLayerHardness: true, erosionNoiseMode: 'raise' },
      })
      return top - (await heightAt(id, 2.5, 0))
    }
    expect(await eroded(false)).toBeGreaterThan(0)
    expect(await eroded(true)).toBeLessThanOrEqual(0)
  })
})
