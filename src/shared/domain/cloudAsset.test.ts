import { describe, expect, it } from 'vitest'
import {
  assetTypeOfRemote,
  cloudPreviewUrl,
  familyOfCloudAsset,
  type CloudAsset,
} from './cloudAsset'

function asset(overrides: Partial<CloudAsset> = {}): CloudAsset {
  return {
    id: 'asset_1',
    name: 'boulder',
    type: 'image',
    remoteType: 'txt2img',
    ownerId: 'team_1',
    createdAt: '2026-08-06T10:00:00.000Z',
    updatedAt: '2026-08-06T10:00:00.000Z',
    privacy: 'private',
    tags: [],
    collectionIds: [],
    ...overrides,
  }
}

describe('assetTypeOfRemote', () => {
  it('files every PBR channel as a picture, whatever its kind says', () => {
    for (const metadataType of ['texture-albedo', 'texture-smoothness', '3d-texture-normal']) {
      expect(assetTypeOfRemote({ kind: 'image', metadataType })).toBe('image')
    }
    expect(assetTypeOfRemote({ kind: '3d', metadataType: '3d-texture-normal' })).toBe('image')
  })

  it('files an LDR skybox as a skybox, though the API calls it an image', () => {
    expect(assetTypeOfRemote({ kind: 'image', metadataType: 'skybox-base-360' })).toBe('skybox')
    expect(assetTypeOfRemote({ kind: 'image', metadataType: 'upscale-skybox' })).toBe('skybox')
  })

  it('files an HDR image as a skybox on its kind alone', () => {
    expect(assetTypeOfRemote({ kind: 'image-hdr' })).toBe('skybox')
  })

  it('trusts an explicit non-image kind over the provenance', () => {
    expect(assetTypeOfRemote({ kind: '3d', metadataType: 'img23d' })).toBe('mesh')
    expect(assetTypeOfRemote({ kind: 'video', metadataType: 'img2video' })).toBe('video')
    expect(assetTypeOfRemote({ kind: 'audio', metadataType: 'txt2audio' })).toBe('audio')
  })

  it('reads what a provenance produced where a search hit has no kind', () => {
    expect(assetTypeOfRemote({ metadataType: 'video23d' })).toBe('mesh')
    expect(assetTypeOfRemote({ metadataType: 'audio2video' })).toBe('video')
  })

  it('turns away data about an asset, even described as the picture it came from', () => {
    expect(
      assetTypeOfRemote({ kind: 'json', metadataType: 'img2txt', mimeType: 'image/png' }),
    ).toBe(null)
    // Data keeps the type of the job that made it: neither a mesh nor a material's picture.
    expect(assetTypeOfRemote({ kind: 'json', metadataType: 'txt23d' })).toBe(null)
    expect(assetTypeOfRemote({ kind: 'text', metadataType: 'texture' })).toBe(null)
  })

  it('falls back on the mime type when nothing else says', () => {
    expect(assetTypeOfRemote({ mimeType: 'model/gltf-binary' })).toBe('mesh')
    expect(assetTypeOfRemote({})).toBeNull()
  })
})

describe('the family an asset of the library was made in', () => {
  it('reads a texture and a channel off its own metadata type, never its kind', () => {
    expect(familyOfCloudAsset(asset({ remoteType: 'texture' }))).toBe('texture')
    expect(familyOfCloudAsset(asset({ remoteType: 'upscale-texture' }))).toBe('texture')
    expect(familyOfCloudAsset(asset({ remoteType: 'texture-normal' }))).toBe('texture')
  })

  it('files a sky by its own shelf', () => {
    expect(familyOfCloudAsset(asset({ type: 'skybox', remoteType: 'skybox-base-360' }))).toBe(
      'skybox',
    )
  })

  it('leaves the rest to what the file itself is, a film included', () => {
    expect(familyOfCloudAsset(asset())).toBeUndefined()
    expect(familyOfCloudAsset(asset({ type: 'mesh', remoteType: 'txt23d' }))).toBeUndefined()
    expect(familyOfCloudAsset(asset({ type: 'audio', remoteType: 'txt2audio' }))).toBeUndefined()
    expect(familyOfCloudAsset(asset({ type: 'video', remoteType: 'txt2video' }))).toBeUndefined()
  })
})

describe('the picture that stands for an asset', () => {
  const url = 'https://cdn.example/assets-transform/a?p=100'
  const thumbnailUrl = 'https://cdn.example/thumbnails/a'

  it('draws a picture from its own file, resized after the signed part', () => {
    expect(cloudPreviewUrl(asset({ url, thumbnailUrl }), 220)).toBe(`${url}&width=220`)
  })

  it('draws a model from its thumbnail, and from nothing without one', () => {
    const model = asset({ type: 'mesh', url })
    expect(cloudPreviewUrl({ ...model, thumbnailUrl }, 40)).toBe(`${thumbnailUrl}?width=40`)
    expect(cloudPreviewUrl(model, 40)).toBeNull()
  })

  it('says nothing for an asset with no picture at all', () => {
    expect(cloudPreviewUrl(asset())).toBeNull()
  })
})
