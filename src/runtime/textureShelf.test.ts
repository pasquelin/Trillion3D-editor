import { afterEach, describe, expect, it, vi } from 'vitest'
import { testEngine } from '@/testing/engine-fixtures'
import {
  bindClaim,
  claimTexture,
  disposeMaterial,
  keepTextures,
  releaseClaim,
  releaseKept,
} from './textureShelf'
import type { TextureClaim, TextureKeep } from './textureShelf'

afterEach(() => vi.restoreAllMocks())

/** The engine's loader, each texture it reads with a `dispose` to count. */
function loading() {
  const freed: ReturnType<typeof vi.fn>[] = []
  const loads = vi.spyOn(testEngine.loader, 'texture').mockImplementation(async () => {
    const texture = testEngine.texture.data(new Uint8Array(4), 1, 1)
    const dispose = vi.fn()
    texture.dispose = dispose
    freed.push(dispose)
    return texture
  })
  return { freed, loads }
}

describe('the one shelf of textures across worlds', () => {
  it('reads a picture once for every holder, and frees it when the last lets go', async () => {
    const { freed, loads } = loading()
    const viewport: TextureClaim = new Set()
    const preview: TextureClaim = new Set()
    const first = await claimTexture(testEngine, viewport, 'a.png', 'memory:a', false)
    const second = await claimTexture(testEngine, preview, 'a.png', 'memory:a', false)
    expect(second).toBe(first)
    expect(loads).toHaveBeenCalledTimes(1)

    releaseClaim(preview)
    await Promise.resolve()
    expect(freed[0]).not.toHaveBeenCalled()
    releaseClaim(viewport)
    await expect.poll(() => freed[0]?.mock.calls.length).toBe(1)
  })

  it('reads a picture at another URL or in another colour space as another texture', async () => {
    const { loads } = loading()
    const claim: TextureClaim = new Set()
    await claimTexture(testEngine, claim, 'b.png', 'memory:b?r=0', false)
    await claimTexture(testEngine, claim, 'b.png', 'memory:b?r=1', false)
    await claimTexture(testEngine, claim, 'b.png', 'memory:b?r=1', true)
    expect(loads).toHaveBeenCalledTimes(3)
    releaseClaim(claim)
  })

  it('keeps what a long-lived holder shares until it lets go, whatever the build', async () => {
    const { freed } = loading()
    const build: TextureClaim = new Set()
    const kept: TextureKeep = new Map()
    await claimTexture(testEngine, build, 'c.png', 'memory:c', false)
    keepTextures(kept, build)
    const material = testEngine.material.meshBasic({})
    bindClaim(material, build)
    disposeMaterial(material)
    await Promise.resolve()
    expect(freed[0]).not.toHaveBeenCalled()
    releaseKept(kept)
    await expect.poll(() => freed[0]?.mock.calls.length).toBe(1)
  })

  it('keeps one revision of a picture: a newer one lets the older go', async () => {
    const { freed } = loading()
    const kept: TextureKeep = new Map()
    for (const revision of [0, 1, 2]) {
      const build: TextureClaim = new Set()
      await claimTexture(testEngine, build, 'e.png', `memory:e?r=${revision}`, false)
      keepTextures(kept, build)
      releaseClaim(build)
    }
    await expect.poll(() => freed.slice(0, 2).map(one => one.mock.calls.length)).toEqual([1, 1])
    expect(freed[2]).not.toHaveBeenCalled()
    releaseKept(kept)
    await expect.poll(() => freed[2]?.mock.calls.length).toBe(1)
  })

  it('asks a picture that failed again the next time', async () => {
    const loads = vi
      .spyOn(testEngine.loader, 'texture')
      .mockRejectedValueOnce(new Error('gone'))
      .mockImplementation(async () => testEngine.texture.data(new Uint8Array(4), 1, 1))
    const claim: TextureClaim = new Set()
    await expect(claimTexture(testEngine, claim, 'd.png', 'memory:d', false)).rejects.toThrow()
    await Promise.resolve()
    await claimTexture(testEngine, new Set(), 'd.png', 'memory:d', false)
    expect(loads).toHaveBeenCalledTimes(2)
    releaseClaim(claim)
  })

  it('gives a material’s claim back once, and a clone of it holds none', async () => {
    const { freed } = loading()
    const build: TextureClaim = new Set()
    await claimTexture(testEngine, build, 'f.png', 'memory:f', false)
    const material = testEngine.material.meshBasic({})
    bindClaim(material, build)
    // Disposing a copy of the material takes nothing from the original's textures.
    const copy = material.clone()
    disposeMaterial(copy)
    await Promise.resolve()
    expect(freed[0]).not.toHaveBeenCalled()
    disposeMaterial(material)
    await expect.poll(() => freed[0]?.mock.calls.length).toBe(1)
    // A second dispose finds nothing left to give back.
    disposeMaterial(material)
    await Promise.resolve()
    expect(freed[0]).toHaveBeenCalledTimes(1)
  })

  it('does not let a good revision go for a newer one that failed to load', async () => {
    const { freed } = loading()
    const kept: TextureKeep = new Map()
    const good: TextureClaim = new Set()
    await claimTexture(testEngine, good, 'g.png', 'memory:g?r=0', false)
    keepTextures(kept, good)
    vi.spyOn(testEngine.loader, 'texture').mockRejectedValueOnce(new Error('gone'))
    const bad: TextureClaim = new Set()
    await expect(claimTexture(testEngine, bad, 'g.png', 'memory:g?r=1', false)).rejects.toThrow()
    keepTextures(kept, bad)
    releaseClaim(good)
    await Promise.resolve()
    expect(freed[0]).not.toHaveBeenCalled()
    releaseKept(kept)
    releaseClaim(bad)
    await expect.poll(() => freed[0]?.mock.calls.length).toBe(1)
  })
})
