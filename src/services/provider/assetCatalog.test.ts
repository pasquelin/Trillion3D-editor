import { describe, expect, it } from 'vitest'
import { assetCatalogOf, type AssetBackend } from './assetCatalog'

function listing(id: string, overrides: Record<string, unknown> = {}): unknown {
  return {
    id,
    kind: 'image',
    mimeType: 'image/png',
    ownerId: 'proj_a',
    createdAt: '2026-08-06T10:00:00.000Z',
    updatedAt: '2026-08-06T10:00:00.000Z',
    privacy: 'private',
    tags: [],
    collectionIds: [],
    metadata: { kind: 'image', type: 'txt2img' },
    ...overrides,
  }
}

type Recorded = { list: unknown[]; search: unknown[] }

function backendSpy(overrides: Partial<AssetBackend> = {}): {
  backend: AssetBackend
  recorded: Recorded
} {
  const recorded: Recorded = { list: [], search: [] }
  const backend: AssetBackend = {
    list: params => {
      recorded.list.push(params)
      return Promise.resolve({ assets: [] })
    },
    search: params => {
      recorded.search.push(params)
      return Promise.resolve({ hits: [], estimatedTotalHits: 0 })
    },
    requestDownload: () => Promise.resolve({ url: 'https://cdn/fresh' }),
    ...overrides,
  }
  return { backend, recorded }
}

describe('listing the library', () => {
  it('drops the records that are not assets without ending the listing', async () => {
    // A page of nothing but captions is not the end: the token is judged on the raw page.
    const { backend } = backendSpy({
      list: () =>
        Promise.resolve({
          assets: [
            listing('asset_1'),
            listing('asset_2', { kind: 'json', metadata: { type: 'img2txt' } }),
          ],
          nextPaginationToken: 'next',
        }),
    })

    const page = await assetCatalogOf(backend).list({ pageSize: 50 })
    expect(page.assets.map(asset => asset.id)).toEqual(['asset_1'])
    expect(page.token).toBe('next')
  })

  it('reports the end when a page comes back empty', async () => {
    const { backend } = backendSpy({
      list: () => Promise.resolve({ assets: [], nextPaginationToken: 'still-here' }),
    })

    expect((await assetCatalogOf(backend).list({ pageSize: 50 })).token).toBeNull()
  })

  it('never asks for a page larger than the API allows', async () => {
    const { backend, recorded } = backendSpy()
    await assetCatalogOf(backend).list({ pageSize: 500 })

    expect(recorded.list[0]).toMatchObject({ pageSize: 100 })
  })

  it('asks for what was made most recently, first', async () => {
    const { backend, recorded } = backendSpy()
    await assetCatalogOf(backend).list({ pageSize: 50 })

    expect(recorded.list[0]).toMatchObject({ sortBy: 'createdAt', sortDirection: 'desc' })
  })

  it('translates a kind to the values the API filters on', async () => {
    const { backend, recorded } = backendSpy()
    await assetCatalogOf(backend).list({ pageSize: 50, types: ['mesh'] })

    expect(recorded.list[0]).toMatchObject({ types: expect.arrayContaining(['txt23d', 'img23d']) })
  })

  // `image` is the residue: listing its forty-odd values would drop every new one the API invents.
  it('asks for no filter for pictures, nor for a mix holding them', async () => {
    const { backend, recorded } = backendSpy()
    await assetCatalogOf(backend).list({ pageSize: 50, types: ['image'] })
    await assetCatalogOf(backend).list({ pageSize: 50, types: ['image', 'mesh'] })

    expect(recorded.list[0]).not.toHaveProperty('types')
    expect(recorded.list[1]).not.toHaveProperty('types')
  })
})

describe('searching the library', () => {
  it('stops paging once the offset reaches what the index estimated', async () => {
    const { backend } = backendSpy({
      search: () => Promise.resolve({ hits: [listing('asset_1')], estimatedTotalHits: 1 }),
    })

    const page = await assetCatalogOf(backend).search({ limit: 20, offset: 0 })
    expect(page.assets).toHaveLength(1)
    expect(page.token).toBeNull()
  })

  it('hands back the next offset while hits remain', async () => {
    const { backend } = backendSpy({
      search: () => Promise.resolve({ hits: [listing('asset_1')], estimatedTotalHits: 30 }),
    })

    expect((await assetCatalogOf(backend).search({ limit: 20, offset: 0 })).token).toBe('1')
  })

  it('says nothing about the public feed: this searches what the key owns', async () => {
    const { backend, recorded } = backendSpy()
    await assetCatalogOf(backend).search({ limit: 20, offset: 0 })

    expect(recorded.search[0]).not.toHaveProperty('public')
    expect(recorded.search[0]).not.toHaveProperty('sortBy')
  })

  it('passes an order through, and drops an empty one', async () => {
    const { backend, recorded } = backendSpy()
    await assetCatalogOf(backend).search({ limit: 20, offset: 0, sortBy: ['createdAt:desc'] })
    await assetCatalogOf(backend).search({ limit: 20, offset: 0, sortBy: [] })

    expect(recorded.search[0]).toMatchObject({ sortBy: ['createdAt:desc'] })
    expect(recorded.search[1]).not.toHaveProperty('sortBy')
  })

  it('draws every hit from the thumbnail', async () => {
    const { backend } = backendSpy({
      search: () =>
        Promise.resolve({
          hits: [listing('asset_1', { url: 'https://cdn.example/assets-transform/asset_1?p=100' })],
          estimatedTotalHits: 1,
        }),
    })

    const page = await assetCatalogOf(backend).search({ limit: 20, offset: 0 })
    expect(page.assets[0]?.thumbnailUrl).toBe('https://cdn.example/thumbnails/asset_1')
  })
})

describe('resolving a file to download', () => {
  it('asks the API for a fresh URL rather than reusing the expiring one', async () => {
    const { backend } = backendSpy()
    expect(await assetCatalogOf(backend).downloadUrl('asset_1')).toBe('https://cdn/fresh')
  })

  it('asks for a conversion when the editor needs another format', async () => {
    let asked: unknown = null
    const { backend } = backendSpy({
      requestDownload: (assetId, body) => {
        asked = { assetId, body }
        return Promise.resolve({ url: 'https://cdn/mesh.glb' })
      },
    })

    await assetCatalogOf(backend).downloadUrl('asset_1', 'glb')
    expect(asked).toEqual({ assetId: 'asset_1', body: { targetFormat: 'glb' } })
  })
})
