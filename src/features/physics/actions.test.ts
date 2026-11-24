// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { registerActions, runAction } from '@/core/actions/registry'
import { useProjectStore, watchedFileSystem } from '@/stores/project'
import { ok } from '@/testing/actions-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { ragdollPart as part } from '@/testing/ragdoll-fixtures'
import schemaText from '../../../public/engine/schema.json?raw'
import { RAGDOLL_ASSET_ACTIONS } from './actions'
import { ragdollAssetDocuments } from './ragdollAssetDocuments'

const MODEL = 'Models/Hero/native/full/manifest.json'

/** The tuning the compile fitted to the body. */
const COMPILED_TUNING = { fall: { land: 0.6 } }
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
          load: async () => ({
            skeleton: { ragdoll: { parts: COMPILED, tuning: COMPILED_TUNING } },
            destroy: () => {},
          }),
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
const tuningOf = (path: string) => ragdollAssetDocuments.entryOf(path)?.value?.tuning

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

  // A part's bone name, a joint's soft limit or the middle of its cone, drawn and taken, was lost
  // at the next read: the file kept only the fields the editor named.
  it('keeps the fields of a part the editor reads nothing of, as the engine is handed them', async () => {
    const path = await created()
    const soft = { margin: 0.1, frequency: 4, damping: 0.5 }
    await ok('ragdollAsset.setPart', {
      path,
      part: 3,
      values: { boneName: 'thigh_l', joint: { soft, planeCentre: 0.3 } },
    })
    expect(partsOf(path)[3]).toMatchObject({
      boneName: 'thigh_l',
      joint: { soft, planeCentre: 0.3, twistMax: 0.5 },
    })
  })

  it('takes a field the compile fitted none of away on a reset, as the engine reads none', async () => {
    const path = await created()
    await ok('ragdollAsset.setPart', { path, part: 3, values: { boneName: 'thigh_l' } })
    await ok('ragdollAsset.setPart', { path, part: 3, values: { boneName: null } })
    expect(partsOf(path)[3]).not.toHaveProperty('boneName')
  })

  // A soft limit given in part replaced the whole of it, and a field of it reset was kept as a
  // null, which the engine then refused.
  it("merges a joint's soft limit field by field, a field reset going as the fit has none", async () => {
    const path = await created()
    const soft = (values: Record<string, unknown>) => ({ joint: { soft: values } })
    await ok('ragdollAsset.setPart', { path, part: 3, values: soft({ margin: 0.1, frequency: 4 }) })
    await ok('ragdollAsset.setPart', { path, part: 3, values: soft({ frequency: 6 }) })
    expect(partsOf(path)[3]?.joint).toMatchObject({ soft: { margin: 0.1, frequency: 6 } })
    await ok('ragdollAsset.setPart', { path, part: 3, values: soft({ margin: null }) })
    expect(partsOf(path)[3]?.joint.soft).toEqual({ frequency: 6 })
  })

  it('keeps the tuning the compile fitted to the body', async () => {
    expect(tuningOf(await created())).toEqual(COMPILED_TUNING)
  })

  it('sets the tuning its body changes value by value, each back by null, one undo step each', async () => {
    const path = await created()
    await ok('ragdollAsset.setTuning', { path, tuning: { body: { reaction: 0.5 } } })
    expect(tuningOf(path)).toEqual({ ...COMPILED_TUNING, body: { reaction: 0.5 } })
    await ok('ragdollAsset.setTuning', { path, tuning: { fall: { land: null } } })
    expect(tuningOf(path)).toEqual({ body: { reaction: 0.5 } })
    await ok('ragdollAsset.undo', { path })
    expect(tuningOf(path)).toEqual({ ...COMPILED_TUNING, body: { reaction: 0.5 } })
    await ok('ragdollAsset.setTuning', { path, tuning: null })
    expect(tuningOf(path)).toBeUndefined()
    await expect(
      ok('ragdollAsset.setTuning', { path, tuning: { body: { reaction: 3 } } }),
    ).rejects.toThrow(/body reaction must be at most 2/)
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
