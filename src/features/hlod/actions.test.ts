import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { registerActions, runAction } from '@/core/actions/registry'
import { hlodLayerOf, type HlodLayerFile } from '@/model/hlodLayer'
import { useProjectStore } from '@/stores/project'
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
          items: { properties: { builder: { enum: ['instanced', 'merge', 'approximate'] } } },
        },
      },
    },
  }),
}))

const NEAR = 'HLOD/Near.hlod.json'
const FAR = 'HLOD/Far.hlod.json'
let fs: FileSystem

const ok = async (name: string, input: unknown) => {
  const result = await runAction(name, input)
  if (!result.ok) throw new Error(result.error)
  return result.data
}

const refused = async (name: string, input: unknown) => (await runAction(name, input)).ok === false

const held = (path: string): HlodLayerFile => hlodLayerDocuments.held(path).value

beforeAll(() => registerActions(HLOD_LAYER_ACTIONS))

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
  ])('refuse %s', async (_what, input) => {
    expect(await refused('hlodLayer.update', input)).toBe(true)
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
