// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { registerActions, runAction } from '@/core/actions/registry'
import type { PhysicsPart } from '@/model/ragdollAsset'
import { useProjectStore, watchedFileSystem } from '@/stores/project'
import { ok } from '@/testing/actions-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import schemaText from '../../../public/engine/schema.json?raw'
import { RAGDOLL_ASSET_ACTIONS } from './actions'
import { ragdollAssetDocuments } from './ragdollAssetDocuments'

const MODEL = 'Models/Hero/native/full/manifest.json'

const part = (bone: number, parent: number, role: string): PhysicsPart => ({
  bone,
  parent,
  role,
  side: 0,
  center: [0, 0.1, 0],
  rotation: [0, 0, 0, 1],
  radius: 0.1,
  halfHeight: 0.1,
  mass: 10,
  joint: {
    position: [0, 0, 0],
    twistAxis: [0, 1, 0],
    planeAxis: [1, 0, 0],
    normalHalfCone: 0.5,
    planeHalfCone: 0.5,
    twistMin: -0.5,
    twistMax: 0.5,
  },
})
/** Pelvis, spine under it, head under the spine, and a thigh beside the spine. */
const COMPILED = [
  part(0, -1, 'pelvis'),
  part(1, 0, 'spine'),
  part(2, 1, 'head'),
  part(3, 0, 'thigh'),
]

// The editor's offscreen world, as far as reading a model's compiled ragdoll goes.
vi.mock('@/engine/captureStage', () => ({
  capture: async (_look: unknown, take: (stage: unknown) => Promise<unknown>) =>
    take({
      world: {
        scene: {
          load: async () => ({ skeleton: { ragdoll: { parts: COMPILED } }, destroy: () => {} }),
        },
      },
    }),
}))
vi.mock('@/vfs/projectUrls', () => ({ editorAssets: { url: async (path: string) => path } }))
// The engine's check finds nothing wrong: what is refused here is the editor's own.
vi.mock('@/engine/loadEngine', () => ({
  loadEngine: async () => ({ ragdoll: { check: async () => [] } }),
}))

beforeAll(() => registerActions(RAGDOLL_ASSET_ACTIONS))

beforeEach(() => {
  useProjectStore.setState({ fs: watchedFileSystem(memoryFileSystem()) })
  // The engine's schema, as the editor fetches it.
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(schemaText)),
  )
})

afterEach(() => vi.unstubAllGlobals())

const Made = z.object({ path: z.string() })
const created = async () => Made.parse(await ok('ragdollAsset.create', { model: MODEL })).path
const partsOf = (path: string) => ragdollAssetDocuments.entryOf(path)?.value?.parts ?? []

describe('a ragdoll asset', () => {
  it("is made from the ragdoll the model's compile fitted, beside the models", async () => {
    const path = await created()
    expect(path).toMatch(/^Models\/Hero.*\.physics\.json$/)
    expect(partsOf(path).map(one => one.role)).toEqual(['pelvis', 'spine', 'head', 'thigh'])
  })

  it("changes a part's capsule and merges its joint, checked against the engine's bounds", async () => {
    const path = await created()
    await ok('ragdollAsset.setPart', {
      path,
      part: 1,
      values: { radius: 0.2, joint: { twistMax: 0.8 } },
    })
    expect(partsOf(path)[1]).toMatchObject({
      radius: 0.2,
      joint: { twistMin: -0.5, twistMax: 0.8 },
    })
  })

  it('refuses to move the tree by hand, or a value past its bound', async () => {
    const path = await created()
    await expect(
      ok('ragdollAsset.setPart', { path, part: 1, values: { parent: 3 } }),
    ).rejects.toThrow(/tree/)
    await expect(
      ok('ragdollAsset.setPart', { path, part: 1, values: { radius: -1 } }),
    ).rejects.toThrow(/radius/)
  })

  it('sends a field reset back to what the compile fitted to the same bone', async () => {
    const path = await created()
    await ok('ragdollAsset.setPart', {
      path,
      part: 1,
      values: { radius: 0.3, joint: { twistMax: 0.9 } },
    })
    await ok('ragdollAsset.setPart', {
      path,
      part: 1,
      values: { radius: null, joint: { twistMax: null } },
    })
    expect(partsOf(path)[1]).toMatchObject({ radius: 0.1, joint: { twistMax: 0.5 } })
  })

  it('removes a part listed before its parent with it', async () => {
    const path = await created()
    ragdollAssetDocuments.change(path, {
      ...ragdollAssetDocuments.held(path).value,
      parts: [part(0, -1, 'pelvis'), part(2, 2, 'head'), part(1, 0, 'spine')],
    })
    await ok('ragdollAsset.removePart', { path, part: 2 })
    expect(partsOf(path).map(one => one.role)).toEqual(['pelvis'])
  })

  it('removes a part with every part below it, the others renumbered', async () => {
    const path = await created()
    await ok('ragdollAsset.removePart', { path, part: 1 })
    const parts = partsOf(path)
    expect(parts.map(one => one.role)).toEqual(['pelvis', 'thigh'])
    expect(parts[1]?.parent).toBe(0)
  })
})

// An agent, or a page that kept them, still sends the names the actions had before.
describe('a ragdoll asset action asked by its earlier name', () => {
  it('runs as the one it became, by its action or its tool name', async () => {
    const path = Made.parse(await ok('physicsAsset.create', { model: MODEL })).path
    await ok('physicsAsset_setPart', { path, part: 1, values: { radius: 0.3 } })
    expect(partsOf(path)[1]).toMatchObject({ radius: 0.3 })
  })

  it('refuses a verb no action of its new name has', async () => {
    const asked = await runAction('physicsAsset.melt', {})
    expect(asked).toMatchObject({ ok: false, error: expect.stringContaining('physicsAsset.melt') })
  })
})
