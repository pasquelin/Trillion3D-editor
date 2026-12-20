import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { TEXTURE_PREVIEW_VERSION } from '#engine/packages/sdk-core/src/contracts/writtenFormats.ts'
import { assertFormat } from '#engine/packages/sdk-core/src/contracts/cache.ts'

/** The Hero the templates copy into every new project (`scripts/build-hero.ts`). */
const HERO = resolve(import.meta.dirname, '../public/characters/Hero/native/full')

const json = (path: string): Record<string, unknown> => JSON.parse(readFileSync(path, 'utf8'))

/**
 * The shipped Hero compiled by the compiler of the engine the editor runs: an engine that moved
 * its cache format refuses an older one whole, and every new project's Hero went missing. A red
 * here asks `node scripts/build-hero.ts` again.
 */
describe('the shipped Hero', () => {
  const pointer = json(join(HERO, 'manifest.json'))
  const folder = join(HERO, String(pointer.key))

  it('is in a cache format the engine reads', () => {
    expect(() => assertFormat(Number(pointer.formatVersion))).not.toThrow()
  })

  it('has texture levels of the version the engine reads', () => {
    const versions = readdirSync(folder)
      .filter(name => name.startsWith('manifest-page-') && name.endsWith('.json'))
      .map(name => json(join(folder, name)).textures)
      .filter(textures => typeof textures === 'object' && textures !== null)
      .map(textures => (textures as { version?: unknown }).version) // a page's texture levels, read for their version alone
    expect(versions).toEqual([TEXTURE_PREVIEW_VERSION])
  })

  it('has clips that never lift the body: the controller makes the jump, the clip bends the legs', () => {
    const glb = readFileSync(resolve(import.meta.dirname, '../public/characters/Hero/Hero.glb'))
    const size = glb.readUInt32LE(12)
    const gltf: {
      nodes: { name?: string; translation?: number[] }[]
      accessors: { bufferView: number; byteOffset?: number; count: number }[]
      bufferViews: { byteOffset?: number }[]
      animations: {
        name: string
        channels: { sampler: number; target: { node: number; path: string } }[]
        samplers: { output: number }[]
      }[]
    } = JSON.parse(glb.subarray(20, 20 + size).toString())
    const bin = glb.subarray(20 + size + 8)
    const hips = gltf.nodes.findIndex(node => node.name === 'Hips')
    const rest = gltf.nodes[hips]?.translation?.[1] ?? 0
    const highest = gltf.animations.map(clip => {
      const channel = clip.channels.find(
        one => one.target.node === hips && one.target.path === 'translation',
      )
      if (!channel) return [clip.name, rest]
      const accessor = gltf.accessors[clip.samplers[channel.sampler]?.output ?? -1]
      if (!accessor) throw new Error(`${clip.name}: no hips track`)
      const from =
        (gltf.bufferViews[accessor.bufferView]?.byteOffset ?? 0) + (accessor.byteOffset ?? 0)
      let top = -Infinity
      for (let at = 0; at < accessor.count; at++)
        top = Math.max(top, bin.readFloatLE(from + (at * 3 + 1) * 4))
      return [clip.name, top]
    })
    for (const [name, top] of highest)
      expect(Number(top), String(name)).toBeLessThanOrEqual(rest + 0.01)
  })
})
