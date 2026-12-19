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
})
