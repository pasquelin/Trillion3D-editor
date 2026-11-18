import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { registerActions, runAction } from '@/core/actions/registry'
import { PARTITION_ACTIONS } from '@/features/level/partitionActions'
import { partitionOf, sceneLayerOf } from '@/features/level/partitionRule'
import { emptyLevel } from '@/model/factory'
import { hlodLayerOf, type HlodLayerFile } from '@/model/hlodLayer'
import { openLevel, useLevelStore } from '@/stores/level'
import { useProjectStore, watchedFileSystem } from '@/stores/project'
import { ok } from '@/testing/actions-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { readJson, type FileSystem } from '@/vfs/types'
import { isRecord } from '@shared/guards'
import { HLOD_LAYER_ACTIONS } from './actions'
import { hlodLayerDocuments } from './hlodLayerDocuments'

vi.mock('@/features/compile/options', () => ({
  compilerFields: async () => ({
    hlod: {
      properties: {
        layers: {
          items: {
            properties: {
              builder: { enum: ['instanced', 'merge', 'approximate'] },
              ...Object.fromEntries(
                [
                  'name',
                  'parent',
                  'spatiallyLoaded',
                  'cellSize',
                  'loadingRange',
                  'mergeMaterials',
                  'allowMeshAssemblies',
                ].map(field => [field, {}]),
              ),
            },
          },
        },
      },
    },
  }),
}))

const NEAR = 'HLOD/Near.hlod.json'
const FAR = 'HLOD/Far.hlod.json'
let fs: FileSystem

const refused = async (name: string, input: unknown) => (await runAction(name, input)).ok === false

const held = (path: string): HlodLayerFile => hlodLayerDocuments.held(path).value

beforeAll(() => registerActions([...HLOD_LAYER_ACTIONS, ...PARTITION_ACTIONS]))

beforeEach(async () => {
  fs = memoryFileSystem({ 'Scenes/Main.scene.json': '{}' })
  useProjectStore.setState({ fs })
  hlodLayerDocuments.useEntries.setState({ entries: {} })
  await ok('hlodLayer.create', { template: 'light', name: 'Near', open: false })
  await ok('hlodLayer.create', { template: 'merged', name: 'Far', open: false })
})

describe('HLOD layer files', () => {
  it('are written from a starting point into the HLOD folder', async () => {
    expect(hlodLayerOf(await readJson(fs, NEAR)).builder).toBe('instanced')
    expect(hlodLayerOf(await readJson(fs, FAR))).toMatchObject({
      builder: 'merge',
      mergeMaterials: true,
    })
  })

  it('start a new builder from its own defaults, keeping where the layer stands', async () => {
    await ok('hlodLayer.update', { path: FAR, settings: { cellSize: 512 }, parent: NEAR })
    await ok('hlodLayer.update', { path: FAR, builder: 'approximate' })

    expect(held(FAR)).toEqual({
      format: 'trillion3d.hlodLayer',
      version: 1,
      builder: 'approximate',
      cellSize: 512,
      parent: NEAR,
    })
  })

  it('take a setting back to the engine default with null, as one undo step each', async () => {
    await ok('hlodLayer.update', { path: FAR, settings: { mergeMaterials: null } })
    expect(held(FAR).mergeMaterials).toBeUndefined()

    await ok('hlodLayer.undo', { path: FAR })
    expect(held(FAR).mergeMaterials).toBe(true)
  })

  it('refuse a parent whose own parents come back to the layer', async () => {
    await ok('hlodLayer.update', { path: FAR, parent: NEAR })

    expect(await refused('hlodLayer.update', { path: NEAR, parent: FAR })).toBe(true)
    expect(await refused('hlodLayer.update', { path: NEAR, parent: NEAR })).toBe(true)
    expect(held(NEAR).parent).toBeUndefined()
  })

  it.each([
    ['a builder the engine does not offer', { path: NEAR, builder: 'nowhere' }],
    ['a parent that is no layer file', { path: NEAR, parent: 'Scenes/Main.scene.json' }],
    ['a parent the project does not hold', { path: NEAR, parent: 'HLOD/Gone.hlod.json' }],
    ['the format itself as a setting', { path: NEAR, settings: { format: 'x' } }],
    ['the parent as a setting, past its own check', { path: NEAR, settings: { parent: NEAR } }],
    ['a name, a file being named by its path', { path: NEAR, settings: { name: 'Near' } }],
    ['a setting the engine gives no layer', { path: NEAR, settings: { nowhere: 1 } }],
  ])('refuse %s', async (_what, input) => {
    expect(await refused('hlodLayer.update', input)).toBe(true)
  })

  it('leave no half chain when a write fails on the way', async () => {
    const write = fs.write.bind(fs)
    vi.spyOn(fs, 'write').mockImplementation(async (path, data) => {
      if (path.endsWith('hlod2.hlod.json')) throw new Error('The disk is full')
      return write(path, data)
    })

    expect(await refused('hlodLayer.createChain', {})).toBe(true)
    expect(await fs.stat('HLOD/hlod3.hlod.json')).toBeNull()
  })

  it('keep a layer of a failed chain that someone wrote meanwhile, and say so', async () => {
    const watched = watchedFileSystem(fs)
    useProjectStore.setState({ fs: watched })
    const write = fs.write.bind(fs)
    vi.spyOn(fs, 'write').mockImplementation(async (path, data) => {
      if (!path.endsWith('hlod2.hlod.json')) return write(path, data)
      // An agent writes the layer made just before; the disk then refuses the next one.
      await watched.write('HLOD/hlod3.hlod.json', JSON.stringify(held(FAR)))
      throw new Error('The disk is full')
    })

    const result = await runAction('hlodLayer.createChain', {})
    expect(result.ok ? '' : result.error).toContain('HLOD/hlod3.hlod.json')
    expect(await fs.stat('HLOD/hlod3.hlod.json')).not.toBeNull()
  })

  it('refuse a loop through an always-loaded layer, which would close once it loads again', async () => {
    await ok('hlodLayer.update', { path: FAR, parent: NEAR, settings: { spatiallyLoaded: false } })

    expect(await refused('hlodLayer.update', { path: NEAR, parent: FAR })).toBe(true)
  })

  it('store a parent as the project lists it, however it was written', async () => {
    const written = { ...held(NEAR), parent: 'HLOD//./Far.hlod.json' }
    await ok('hlodLayer.set', { path: NEAR, layer: written })
    expect(held(NEAR).parent).toBe(FAR)

    await ok('hlodLayer.update', { path: NEAR, parent: `./${FAR}` })
    expect(held(NEAR).parent).toBe(FAR)
  })

  // As its file is read: an agent's setting under the compiler's earlier name is refused no more.
  it('take a setting given under its earlier name under the one it took', async () => {
    await ok('hlodLayer.set', { path: NEAR, layer: { ...held(NEAR), allowAssemblies: true } })
    expect(held(NEAR)).toMatchObject({ allowMeshAssemblies: true })
    expect(held(NEAR)).not.toHaveProperty('allowAssemblies')
  })

  it('take a parent whose own chain is broken farther up, as the panels show it', async () => {
    await fs.write(
      'HLOD/Mid.hlod.json',
      JSON.stringify({ ...held(FAR), parent: 'HLOD/Gone.hlod.json' }),
    )

    await ok('hlodLayer.update', { path: NEAR, parent: 'HLOD/Mid.hlod.json' })
    expect(held(NEAR).parent).toBe('HLOD/Mid.hlod.json')
  })

  it('say a loop is one, though the layer it comes back to does not read', async () => {
    await ok('hlodLayer.update', { path: NEAR, parent: FAR })
    await ok('hlodLayer.save', { path: NEAR })
    await fs.write('HLOD/Broken.hlod.json', '{ not json')
    await fs.write(NEAR, JSON.stringify({ ...held(NEAR), parent: 'HLOD/Broken.hlod.json' }))
    hlodLayerDocuments.useEntries.setState({ entries: {} })

    const result = await runAction('hlodLayer.set', {
      path: 'HLOD/Broken.hlod.json',
      layer: { format: 'trillion3d.hlodLayer', version: 1, builder: 'merge', parent: NEAR },
    })
    expect(result.ok ? '' : result.error).toContain('come back to HLOD/Broken.hlod.json')
  })

  it('make the engine’s default chain at once, each layer the next one’s parent', async () => {
    const made = await ok('hlodLayer.createChain', {})
    const paths = isRecord(made) && Array.isArray(made.paths) ? made.paths : []

    expect(paths).toEqual([
      'HLOD/hlod0.hlod.json',
      'HLOD/hlod1.hlod.json',
      'HLOD/hlod2.hlod.json',
      'HLOD/hlod3.hlod.json',
    ])
    expect(paths.map(path => held(String(path)).builder)).toEqual([
      'instanced',
      'merge',
      'merge',
      'merge',
    ])
    expect(paths.map(path => held(String(path)).parent)).toEqual([...paths.slice(1), undefined])
  })

  it('are written by save', async () => {
    await ok('hlodLayer.update', { path: NEAR, settings: { spatiallyLoaded: false } })
    await ok('hlodLayer.save', { path: NEAR })

    expect(hlodLayerOf(await readJson(fs, NEAR)).spatiallyLoaded).toBe(false)
  })
})

describe('the scene’s last stand-ins at any distance', () => {
  const CHAIN = ['hlod0', 'hlod1', 'hlod2', 'hlod3'].map(name => `HLOD/${name}.hlod.json`)
  const sceneLayer = () => sceneLayerOf(partitionOf(useLevelStore.getState().level))
  /** The head of a second engine chain, made when the first one may not be taken. */
  const SECOND = 'HLOD/hlod0-2.hlod.json'
  /** The engine's chain made for the scene, then left: one the next call may take again. */
  const leaveChain = async () => {
    await ok('level.setHlodForever', { on: true })
    await ok('level.setDefaultHlodLayer', { layer: null })
  }

  beforeEach(() => openLevel('Scenes/Main.scene.json', emptyLevel('Main')))

  it('makes the engine’s chain for a scene naming none, and saves its far end', async () => {
    expect(await ok('level.setHlodForever', { on: true })).toMatchObject({
      layer: CHAIN[3],
      saved: true,
    })

    expect(sceneLayer()).toBe(CHAIN[0])
    expect(hlodLayerOf(await readJson(fs, CHAIN[3] ?? '')).spatiallyLoaded).toBe(false)
  })

  it('takes back the chain an undone choice left rather than make a second one', async () => {
    await leaveChain()
    await ok('hlodLayer.update', { path: CHAIN[3], settings: { spatiallyLoaded: null } })
    await ok('level.setHlodForever', { on: true })

    expect(sceneLayer()).toBe(CHAIN[0])
    expect(await fs.stat(SECOND)).toBeNull()
    expect(held(CHAIN[3] ?? '').spatiallyLoaded).toBe(false)
  })

  it('never takes a chain someone tuned, as the engine never made it', async () => {
    await leaveChain()
    await ok('hlodLayer.update', { path: CHAIN[1], settings: { cellSize: 300 } })
    await ok('level.setHlodForever', { on: true })

    expect(sceneLayer()).toBe(SECOND)
  })

  it('never takes a chain another scene names', async () => {
    await leaveChain()
    await fs.write(
      'Scenes/Other.scene.json',
      JSON.stringify({ partition: { hlodLayer: CHAIN[0] } }),
    )
    await ok('level.setHlodForever', { on: true })

    expect(sceneLayer()).toBe(SECOND)
  })

  it('never takes a chain another scene reaches through a layer of its own', async () => {
    await leaveChain()
    await ok('hlodLayer.update', { path: NEAR, parent: CHAIN[0] })
    await ok('hlodLayer.save', { path: NEAR })
    await fs.write('Scenes/Other.scene.json', JSON.stringify({ partition: { hlodLayer: NEAR } }))
    await ok('level.setHlodForever', { on: true })

    expect(sceneLayer()).toBe(SECOND)
  })

  it('never takes a chain a layer of the project builds on, which a scene may name later', async () => {
    await leaveChain()
    await ok('hlodLayer.update', { path: CHAIN[3], settings: { spatiallyLoaded: null } })
    await ok('hlodLayer.update', { path: NEAR, parent: CHAIN[0] })
    await ok('level.setHlodForever', { on: true })

    expect(sceneLayer()).toBe(SECOND)
  })

  it('takes no chain while a layer does not read, which may build on it', async () => {
    await leaveChain()
    await ok('hlodLayer.update', { path: CHAIN[3], settings: { spatiallyLoaded: null } })
    await fs.write('HLOD/Broken.hlod.json', '{ "parent": "HLOD/hlod1.hlod.json",')
    await ok('level.setHlodForever', { on: true })

    expect(sceneLayer()).toBe(SECOND)
  })

  it('leaves its far end unwritten when it already is so', async () => {
    await ok('level.setHlodForever', { on: true })
    const write = vi.spyOn(fs, 'write')
    await ok('level.setHlodForever', { on: true })

    expect(write).not.toHaveBeenCalled()
  })

  it('reads the scene as it stands when its turn comes: on then off at once ends off', async () => {
    await Promise.all([
      ok('level.setHlodForever', { on: true }),
      ok('level.setHlodForever', { on: false }),
    ])

    expect(sceneLayer()).toBe(CHAIN[0])
    expect(held(CHAIN[3] ?? '').spatiallyLoaded).toBeUndefined()
  })

  it('writes nothing for off on a scene naming no layer, nor makes two chains at once', async () => {
    expect(await ok('level.setHlodForever', { on: false })).toMatchObject({ layer: null })
    expect(await fs.stat(CHAIN[0] ?? '')).toBeNull()

    await Promise.all([
      ok('level.setHlodForever', { on: true }),
      ok('level.setHlodForever', { on: true }),
    ])
    expect(await fs.stat(SECOND)).toBeNull()
  })

  it('reads the scene’s layer as the panels do: a path written otherwise names none', async () => {
    openLevel('Scenes/Main.scene.json', {
      ...emptyLevel('Main'),
      partition: { hlodLayer: `./${NEAR}` },
    })

    expect(await refused('level.setHlodForever', { on: true })).toBe(true)
    expect(held(NEAR).spatiallyLoaded).toBeUndefined()
  })

  it('turns off what it reaches though a parent past the end does not read', async () => {
    await ok('hlodLayer.update', { path: FAR, settings: { spatiallyLoaded: false } })
    await fs.write(FAR, JSON.stringify({ ...held(FAR), parent: 'HLOD/Gone.hlod.json' }))
    hlodLayerDocuments.forget(FAR)
    await ok('hlodLayer.update', { path: NEAR, parent: FAR })
    await ok('level.setDefaultHlodLayer', { layer: NEAR })

    await ok('level.setHlodForever', { on: false })
    expect(held(FAR).spatiallyLoaded).toBeUndefined()
  })

  it('turns off every layer of the chain that would end it, none farther taking over', async () => {
    const MID = 'HLOD/Mid.hlod.json'
    await ok('hlodLayer.create', { template: 'merged', name: 'Mid', open: false })
    await ok('hlodLayer.update', { path: MID, parent: FAR, settings: { spatiallyLoaded: false } })
    await ok('hlodLayer.update', { path: FAR, settings: { spatiallyLoaded: false } })
    await ok('hlodLayer.update', { path: NEAR, parent: MID })
    await ok('level.setDefaultHlodLayer', { layer: NEAR })

    await ok('level.setHlodForever', { on: false })

    expect([held(MID).spatiallyLoaded, held(FAR).spatiallyLoaded]).toEqual([undefined, undefined])
  })

  it('ends the scene’s own chain, and leaves a tab’s unsaved changes to be saved there', async () => {
    await ok('hlodLayer.update', { path: NEAR, parent: FAR })
    await ok('level.setDefaultHlodLayer', { layer: NEAR })
    await ok('hlodLayer.update', { path: FAR, settings: { cellSize: 512 } })

    expect(await ok('level.setHlodForever', { on: true })).toMatchObject({
      layer: FAR,
      saved: false,
    })
    expect(held(FAR).spatiallyLoaded).toBe(false)
    expect(hlodLayerOf(await readJson(fs, FAR)).spatiallyLoaded).toBeUndefined()
  })
})
