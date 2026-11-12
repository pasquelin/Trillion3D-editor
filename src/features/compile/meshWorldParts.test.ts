import { beforeEach, describe, expect, it, vi } from 'vitest'
import { newMaterial } from '@/model/materialAsset'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { openInStore } from '@/testing/project-fixtures'
import { engineMeshParts } from './meshWorldParts'

const mocks = vi.hoisted(() => ({ held: 'unsaved edit' }))

vi.mock('@/engine/loadEngine', () => ({ loadEngine: vi.fn() }))
vi.mock('@/vfs/projectUrls', () => ({
  editorAssets: {
    url: (path: string) => Promise.resolve(path),
    read: () => Promise.resolve(mocks.held),
  },
  projectFileBytes: vi.fn(),
}))
// The material read through the source it is given: its content says which one that was.
vi.mock('@/runtime/materialFiles', () => ({
  resolveMaterial: async (path: string, source: { read(path: string): Promise<unknown> }) => ({
    file: { ...newMaterial(), content: await source.read(path) },
    faults: [],
    chain: [path],
  }),
}))

describe('the material files a mesh is stamped and baked by', () => {
  beforeEach(() => {
    openInStore(memoryFileSystem({ 'Materials/Rust.mtlx': 'saved file' }), 'a')
  })

  it('reads the saved file for the bake and the open document for staleness', async () => {
    const bake = await engineMeshParts('saved').look('Materials/Rust.mtlx')
    const live = await engineMeshParts('open').look('Materials/Rust.mtlx')

    expect(bake?.content).toContain('saved file')
    expect(live?.content).toContain('unsaved edit')
  })
})
