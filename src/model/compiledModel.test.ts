import { describe, expect, it } from 'vitest'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { compiledManifestIn, modelHolding, placedModel } from './compiledModel'

const HERO = {
  'Models/Hero/source.gltf': '{}',
  'Models/Hero/source.bin': 'bytes',
  'Models/Hero/native/.lock': '',
  'Models/Hero/native/full/manifest.json': '{}',
  'Models/Hero/native/objects/a.bin': 'page',
}

describe('a compiled model', () => {
  it('is a folder whose native cache holds a manifest, the full one first', async () => {
    const fs = memoryFileSystem({ ...HERO, 'Models/Hero/native/lite/manifest.json': '{}' })

    expect((await compiledManifestIn(fs, 'Models/Hero'))?.path).toBe(
      'Models/Hero/native/full/manifest.json',
    )
  })

  it('is not a folder holding only a source, nor one whose cache has no manifest yet', async () => {
    const fs = memoryFileSystem({
      'Models/Robot/scene.gltf': '{}',
      'Models/Half/native/objects/a.bin': 'page',
    })

    expect(await compiledManifestIn(fs, 'Models/Robot')).toBeNull()
    expect(await compiledManifestIn(fs, 'Models/Half')).toBeNull()
    expect(await compiledManifestIn(fs, 'Models')).toBeNull()
  })

  it('is found from anything inside it, never from the folders around it', async () => {
    const fs = memoryFileSystem(HERO)

    expect(await modelHolding(fs, 'Models/Hero/native/full/manifest.json')).toBe('Models/Hero')
    expect(await modelHolding(fs, 'Models/Hero')).toBe('Models/Hero')
    expect(await modelHolding(fs, 'Models')).toBeNull()
  })

  it('is placed named after its folder, not after the cache its manifest sits in', () => {
    const manifest = 'Models/Hero/native/full/manifest.json'

    expect(placedModel(manifest, [1, 0, 2])).toEqual({
      kind: 'model',
      name: 'Hero',
      position: [1, 0, 2],
      patch: { source: manifest },
    })
  })
})
