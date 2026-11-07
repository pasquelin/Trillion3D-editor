import { describe, expect, it } from 'vitest'
import { cloudAssetOfHit, cloudAssetOfListing, fileWordsOf } from './assetNormalizer'

const LISTING = {
  id: 'asset_1',
  ownerId: 'proj_a',
  createdAt: '2026-08-06T10:00:00.000Z',
  updatedAt: '2026-08-06T11:00:00.000Z',
  kind: 'image',
  mimeType: 'image/png',
  privacy: 'private',
  status: 'success',
  tags: ['hero', 'stone'],
  collectionIds: ['col_1'],
  url: 'https://cdn.cloud.scenario.com/assets/asset_1?Policy=x&Signature=y',
  thumbnail: { assetId: 'asset_t', url: 'https://cdn.cloud.scenario.com/thumbnails/asset_1' },
  metadata: {
    kind: 'image',
    type: 'txt2img',
    prompt: 'mossy boulder',
    modelId: 'model_flux',
    seed: 7,
  },
  properties: { size: 4096, width: 1024, height: 768 },
}

describe('an asset from a listing', () => {
  it('reads the fields a browser needs', () => {
    expect(cloudAssetOfListing(LISTING)).toMatchObject({
      id: 'asset_1',
      type: 'image',
      remoteType: 'txt2img',
      ownerId: 'proj_a',
      privacy: 'private',
      tags: ['hero', 'stone'],
      collectionIds: ['col_1'],
      width: 1024,
      height: 768,
      bytes: 4096,
    })
  })

  it('names a generated asset after its prompt, since the API gives it no name', () => {
    expect(cloudAssetOfListing(LISTING)?.name).toBe('mossy boulder')
  })

  it('prefers the name when the asset carries one', () => {
    const named = { ...LISTING, metadata: { ...LISTING.metadata, name: 'Boulder.png' } }
    expect(cloudAssetOfListing(named)?.name).toBe('Boulder.png')
  })

  it('takes no asset id for a name: the API writes one there for some outputs', () => {
    const own = { ...LISTING, metadata: { ...LISTING.metadata, name: 'asset_1' } }
    const other = { ...LISTING, metadata: { kind: 'image', type: 'uploaded', name: 'asset_zz' } }
    expect(cloudAssetOfListing(own)?.name).toBe('mossy boulder')
    expect(cloudAssetOfListing(other)?.name).toBe('asset_1')
  })

  it('falls back to the id rather than leaving a cell blank', () => {
    const bare = { ...LISTING, metadata: { kind: 'image', type: 'uploaded' } }
    expect(cloudAssetOfListing(bare)?.name).toBe('asset_1')
  })

  it('takes no asset id for a prompt: a piped output names its source there', () => {
    const piped = { ...LISTING, metadata: { kind: 'image', type: 'texture', prompt: 'asset_9' } }
    expect(cloudAssetOfListing(piped)?.name).toBe('asset_1')
  })

  it('carries the generation behind it, and leaves an uploaded file without one', () => {
    expect(cloudAssetOfListing(LISTING)?.generation).toMatchObject({
      modelId: 'model_flux',
      prompt: 'mossy boulder',
      seed: 7,
    })
    const uploaded = { ...LISTING, metadata: { kind: 'image', type: 'uploaded' } }
    expect(cloudAssetOfListing(uploaded)?.generation).toBeUndefined()
  })

  it('keeps both URLs apart, since only one of them may be altered', () => {
    const asset = cloudAssetOfListing(LISTING)
    expect(asset?.url).toContain('Signature=y')
    expect(asset?.thumbnailUrl).toBe('https://cdn.cloud.scenario.com/thumbnails/asset_1')
  })

  it('turns away what is data about an asset rather than an asset', () => {
    const caption = { ...LISTING, kind: 'json', metadata: { kind: 'json', type: 'img2txt' } }
    expect(cloudAssetOfListing(caption)).toBeNull()
  })

  it('refuses a record with no identifier rather than inventing one', () => {
    expect(cloudAssetOfListing({ kind: 'image' })).toBeNull()
    expect(cloudAssetOfListing(null)).toBeNull()
    expect(cloudAssetOfListing('asset_1')).toBeNull()
  })

  it('survives a response missing everything optional', () => {
    const bare = { id: 'asset_1', kind: 'image', metadata: { kind: 'image', type: 'uploaded' } }
    expect(cloudAssetOfListing(bare)).toMatchObject({
      id: 'asset_1',
      type: 'image',
      privacy: 'private',
      tags: [],
      collectionIds: [],
    })
  })

  it('reads a skybox as a skybox even though its kind says image', () => {
    const skybox = { ...LISTING, metadata: { kind: 'image', type: 'skybox-base-360' } }
    expect(cloudAssetOfListing(skybox)?.type).toBe('skybox')
  })
})

describe('an asset from a search hit', () => {
  // A hit carries neither `kind` nor `properties`: only `metadata.kind` survives.
  const HIT = {
    id: 'asset_2',
    ownerId: 'proj_a',
    teamId: 'team_a',
    createdAt: '2026-08-06T10:00:00.000Z',
    updatedAt: '2026-08-06T10:00:00.000Z',
    mimeType: 'video/mp4',
    privacy: 'public',
    tags: [],
    collectionIds: [],
    score: 0.82,
    metadata: { kind: 'video', type: 'img2video', width: 1920, height: 1080 },
  }

  it('finds the kind that only survives inside the metadata', () => {
    expect(cloudAssetOfHit(HIT)).toMatchObject({ id: 'asset_2', type: 'video', privacy: 'public' })
  })

  it('falls back to the dimensions the metadata duplicates, since properties is absent', () => {
    expect(cloudAssetOfHit(HIT)).toMatchObject({ width: 1920, height: 1080 })
  })

  it('leaves the size out rather than guessing, since a hit does not report one', () => {
    expect(cloudAssetOfHit(HIT)?.bytes).toBeUndefined()
  })

  it('reads the kind off the mime type when even the metadata has none', () => {
    const sparse = { id: 'asset_3', mimeType: 'audio/wav', metadata: { type: 'uploaded-audio' } }
    expect(cloudAssetOfHit(sparse)?.type).toBe('audio')
  })

  // Measured by ADS: 28 MB for one upscaled texture against 1.6 KB for its thumbnail.
  it('fills in the thumbnail the shape omits, from the CDN its signed URL names', () => {
    const withUrl = { ...HIT, url: 'https://cdn.example/assets-transform/asset_2?p=100' }
    expect(cloudAssetOfHit(withUrl)?.thumbnailUrl).toBe('https://cdn.example/thumbnails/asset_2')
  })

  it('has nothing to derive from without a URL', () => {
    expect(cloudAssetOfHit(HIT)?.thumbnailUrl).toBeUndefined()
  })

  it('does not fail a whole page over one unparseable URL', () => {
    expect(cloudAssetOfHit({ ...HIT, url: 'not a url' })?.thumbnailUrl).toBeUndefined()
  })

  it('turns away a hit it cannot read, rather than deriving a thumbnail for nothing', () => {
    expect(
      cloudAssetOfHit({ id: 'asset_4', metadata: { kind: 'json', type: 'img2txt' } }),
    ).toBeNull()
    expect(cloudAssetOfHit(null)).toBeNull()
  })
})

describe('the words a file of an asset is named after', () => {
  it('takes its own name without the extension the file takes again', () => {
    expect(fileWordsOf({ name: 'robot.fbx', prompt: 'a robot' })).toBe('robot')
    expect(fileWordsOf({ name: 'photo.jpeg' })).toBe('photo')
    expect(fileWordsOf({ name: 'Boulder.PNG' })).toBe('Boulder')
  })

  it('cuts no dot among words', () => {
    expect(fileWordsOf({ name: 'v1.2 hero' })).toBe('v1.2 hero')
  })

  it('reads the prompt where it has no name, and no asset id as either', () => {
    expect(fileWordsOf({ prompt: 'mossy stones' })).toBe('mossy stones')
    expect(fileWordsOf({ name: 'asset_x', prompt: 'mossy stones' })).toBe('mossy stones')
    // A piped output names the asset it came from there: the file is then named after its model.
    expect(fileWordsOf({ prompt: 'asset_bNhRTUzyo7oh' })).toBeUndefined()
    expect(fileWordsOf({})).toBeUndefined()
    expect(fileWordsOf(undefined)).toBeUndefined()
  })
})
