import { describe, expect, it } from 'vitest'
import type { CloudQuery } from '@shared/domain/cloudAsset'
import type { Job } from '@shared/domain/job'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { aimAtProject } from '@/stores/project'
import { openInStore } from '@/testing/project-fixtures'
import { browseLibrary, filterExpression } from './assetLibrary'
import { assetCatalogOf, type AssetBackend } from './assetCatalog'
import { apiFailureOf, type Credentials } from './client'
import { adapterOf } from './clouds'

const record = (id: string, kind: string, type: string, extra: Record<string, unknown> = {}) => ({
  id,
  kind,
  metadata: { kind, type },
  createdAt: '2026-08-06T10:00:00.000Z',
  ...extra,
})

/** A recorder standing in for the API, its pages given in order. */
function recorder(pages: { list?: AssetBackend['list']; search?: AssetBackend['search'] }) {
  const calls: { list: unknown[]; search: unknown[] } = { list: [], search: [] }
  const backend: AssetBackend = {
    list: async params => {
      calls.list.push(params)
      return (await pages.list?.(params)) ?? { assets: [] }
    },
    search: async params => {
      calls.search.push(params)
      return (await pages.search?.(params)) ?? { hits: [], estimatedTotalHits: 0 }
    },
    requestDownload: async () => ({ url: 'https://cdn/fresh' }),
  }
  return { calls, remote: assetCatalogOf(backend) }
}

describe('a page of the library', () => {
  it('lists at rest, and hands a marked cursor back', async () => {
    const { calls, remote } = recorder({
      list: async () => ({
        assets: [record('asset_1', 'image', 'txt2img')],
        nextPaginationToken: 'abc',
      }),
    })

    const page = await browseLibrary(remote, {})

    expect(calls.search).toHaveLength(0)
    expect(page.assets.map(asset => asset.id)).toEqual(['asset_1'])
    expect(page.cursor).toBe('t:abc')
  })

  it('follows the cursor it handed out', async () => {
    const { calls, remote } = recorder({})
    await browseLibrary(remote, { cursor: 't:abc' })

    expect(calls.list[0]).toMatchObject({ paginationToken: 'abc' })
  })

  it('searches once words are asked, newest first unless relevance is', async () => {
    const hits = { hits: [record('asset_1', 'image', 'txt2img')], estimatedTotalHits: 3 }
    const { calls, remote } = recorder({ search: async () => hits })

    const newest = await browseLibrary(remote, { text: 'stone wall' })
    const ranked = await browseLibrary(remote, { text: 'stone wall', order: 'relevance' })

    expect(calls.list).toHaveLength(0)
    expect(calls.search[0]).toMatchObject({ query: 'stone wall', sortBy: ['createdAt:desc'] })
    expect(calls.search[1]).not.toHaveProperty('sortBy')
    expect(newest.cursor).toBe('o:1')
    expect(ranked.cursor).toBe('r:1')
  })

  it('remembers in its cursor which order it was walking', async () => {
    const { calls, remote } = recorder({})
    await browseLibrary(remote, { text: 'wall', cursor: 'r:40' })
    await browseLibrary(remote, { text: 'wall', cursor: 'o:40' })

    expect(calls.search[0]).toMatchObject({ offset: 40 })
    expect(calls.search[0]).not.toHaveProperty('sortBy')
    expect(calls.search[1]).toMatchObject({ offset: 40, sortBy: ['createdAt:desc'] })
  })

  it('bounds an offset nothing in the index can answer for', async () => {
    const { calls, remote } = recorder({})
    await browseLibrary(remote, { text: 'wall', cursor: 'o:1e99' })

    expect(calls.search[0]).toMatchObject({ offset: 10_000 })
  })

  it('searches on tags alone: the listing honours them for public assets only', async () => {
    const { calls, remote } = recorder({})
    await browseLibrary(remote, { tags: ['hero'] })

    expect(calls.search[0]).toMatchObject({ filter: 'tags = "hero"' })
  })

  it('keeps only the kinds asked, a filter the API cannot say for pictures', async () => {
    const { remote } = recorder({
      list: async () => ({
        assets: [record('asset_1', 'image', 'txt2img'), record('asset_2', '3d', 'txt23d')],
      }),
    })

    const page = await browseLibrary(remote, { types: ['image'] })

    expect(page.assets.map(asset => asset.id)).toEqual(['asset_1'])
    // What the API answered stays readable: the listing moved on past both.
    expect(page.seen).toEqual(['asset_1', 'asset_2'])
  })

  it('never asks past what the API allows in one page', async () => {
    const { calls, remote } = recorder({})
    await browseLibrary(remote, { pageSize: 500 })

    expect(calls.list[0]).toMatchObject({ pageSize: 100 })
  })
})

describe('the search filter', () => {
  it('narrows by tag and widens among kinds, the sky being a picture to the API', () => {
    const query: CloudQuery = { tags: ['a"b'], types: ['mesh', 'skybox', 'image'] }
    expect(filterExpression(query)).toBe('tags = "a\\"b" AND (kind = "3d" OR kind = "image")')
  })

  it('says nothing when nothing narrows: an empty filter risks a 400', () => {
    expect(filterExpression({})).toBeUndefined()
  })
})

/** The SDK itself, on a recorded transport: what actually goes on the wire, and what comes back. */
function wired(answer: (url: URL, init: RequestInit | undefined) => Response) {
  const requests: { url: URL; init: RequestInit | undefined }[] = []
  const downloads: string[] = []
  // The open project, which a collect writes into.
  openInStore(memoryFileSystem({}))
  const adapter = adapterOf('scenario')
  if (!adapter) throw new Error('no adapter')
  const credentials: Credentials = { key: 'k', secret: 's' }
  const services = adapter.build(
    { id: 'a', name: 'Studio', credentials, providerId: 'scenario' },
    {
      transport: () => async (input, init) => {
        const url = new URL(input instanceof Request ? input.url : String(input))
        requests.push({ url, init })
        return answer(url, init)
      },
      note: () => undefined,
      revisionOf: () => 0,
      folderOf: async () => 'Images',
      freePath: async (_, path) => path,
      download: async url => {
        downloads.push(url)
        return new Uint8Array()
      },
    },
  )
  const { library } = services
  if (!library) throw new Error('no library')
  return { library, requests, downloads, collect: services.collect }
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

describe('the library, through the SDK', () => {
  it('lists through GET /assets with the kinds asked', async () => {
    const { library, requests } = wired(() =>
      json({ assets: [record('asset_1', '3d', 'txt23d')], nextPaginationToken: 'next' }),
    )

    const page = await library.browse({ types: ['mesh'], pageSize: 60 })

    const [request] = requests
    expect(request?.url.pathname).toMatch(/\/assets$/)
    expect(request?.url.searchParams.get('pageSize')).toBe('60')
    expect(request?.url.search).toContain('txt23d')
    expect(page).toMatchObject({ cursor: 't:next' })
    expect(page.assets[0]).toMatchObject({ id: 'asset_1', type: 'mesh' })
  })

  it('searches through POST /search/assets with the words asked', async () => {
    const { library, requests } = wired(() =>
      json({ hits: [record('asset_1', 'image', 'txt2img')], estimatedTotalHits: 1 }),
    )

    const page = await library.browse({ text: 'stone' })

    const [request] = requests
    expect(request?.url.pathname).toMatch(/\/search\/assets$/)
    expect(request?.init?.method).toBe('POST')
    expect(JSON.parse(String(request?.init?.body))).toMatchObject({ query: 'stone', offset: 0 })
    expect(page.cursor).toBeNull()
  })

  it('reduces a refusal to the code the screen says it by', async () => {
    const { library } = wired(() => json({ message: 'nope' }, 401))

    const refused = await library.browse({}).catch((error: unknown) => error)

    expect(apiFailureOf(refused)).toBe('invalid-credentials')
  })

  it('reads records to land, leaving out what is no file', async () => {
    const { library, requests } = wired(() =>
      json({
        assets: [
          record('asset_1', '3d', 'txt23d', {
            url: 'https://cdn/x.fbx',
            mimeType: 'application/vnd.autodesk.fbx',
          }),
          record('asset_2', 'json', 'img2txt', { url: 'https://cdn/x.json' }),
        ],
      }),
    )

    const found = await library.landable(['asset_1', 'asset_2'])

    expect(requests[0]?.url.pathname).toMatch(/\/assets\/get-bulk$/)
    expect(found.map(one => one.asset.id)).toEqual(['asset_1'])
  })

  it('asks the CDN to convert a mesh, whatever format its record names', async () => {
    const { library, requests } = wired((url, init) =>
      url.pathname.endsWith('/download')
        ? json({ url: `https://cdn/converted?${String(init?.body)}` })
        : json({ assets: [record('asset_1', '3d', 'txt23d', { url: 'https://cdn/x.fbx' })] }),
    )

    const [one] = await library.landable(['asset_1'])
    const output = await one?.source()

    expect(requests.at(-1)?.url.pathname).toMatch(/\/assets\/asset_1\/download$/)
    expect(output).toMatchObject({ kind: 'model', extension: '.glb' })
    expect(output?.url).toContain('glb')
  })

  it('files an asset by the shelf the library shows it on, where its kind and type disagree', async () => {
    const { library } = wired(url =>
      url.pathname.endsWith('/download')
        ? json({ url: 'https://cdn/converted.glb' })
        : json({ assets: [record('asset_1', 'image', 'img23d', { url: 'https://cdn/x.png' })] }),
    )

    const [one] = await library.landable(['asset_1'])

    expect(one?.asset.type).toBe('mesh')
    expect(await one?.source()).toMatchObject({ kind: 'model', extension: '.glb' })
  })

  it("names a file after the asset's own name, without the extension it came with", async () => {
    const { library } = wired(() =>
      json({
        assets: [
          record('asset_1', 'image', 'uploaded', {
            url: 'https://cdn/x.jpeg',
            metadata: { kind: 'image', type: 'uploaded', name: 'photo.jpeg' },
          }),
        ],
      }),
    )

    const [one] = await library.landable(['asset_1'])

    expect(await one?.source()).toMatchObject({ words: 'photo', extension: '.jpeg' })
  })

  it('brings a generated model down as glb too, by the same rule', async () => {
    const { collect, downloads } = wired(url =>
      url.pathname.endsWith('/download')
        ? json({ url: 'https://cdn/converted.glb' })
        : json({
            assets: [
              record('asset_1', '3d', 'txt23d', { url: 'https://cdn/x.vox' }),
              record('asset_2', 'json', 'txt23d', { url: 'https://cdn/x.json' }),
            ],
          }),
    )
    // `as`: the collector reads the label, the prompt and the model alone.
    const job = { label: 'Voxel Crafter', prompt: 'a crate', targetId: 'model_x' } as Job

    const landed = await collect(aimAtProject(), job, ['asset_1', 'asset_2'])

    expect(downloads).toEqual(['https://cdn/converted.glb'])
    // One file, the data left out: not numbered as one of a series.
    expect(landed).toEqual([{ assetId: 'asset_1', path: 'Images/a crate.glb' }])
  })
})
