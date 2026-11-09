import { describe, expect, it, vi } from 'vitest'
import { HERO_ASSETS, HERO_MANIFEST } from '@/templates/hero'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { joinPath, readText } from '@/vfs/types'
import { copyTemplateAssets, laidWhole } from './templateAssets'

vi.mock('@/engine/loadEngine', () => ({
  editorUrl: (path: string) => path,
  servedFolder: async () => ['manifest.json', 'pages/0.bin', 'pages/1.bin'],
}))
vi.mock('@/runtime/assetRead', () => ({
  fetchBytes: async (url: string) => new TextEncoder().encode(`served ${url}`),
}))

const HERO = { from: 'characters/Hero', to: 'Models/Hero', whole: 'manifest.json' }

describe('a template’s shipped folders', () => {
  it('complete a copy cut short, keeping what it laid and writing its whole file last', async () => {
    // Cut short: one file laid, one left empty mid-write, the whole file never reached.
    const fs = memoryFileSystem({
      'Models/Hero/pages/0.bin': 'laid before',
      'Models/Hero/pages/1.bin': '',
    })
    const written: string[] = []
    const write = fs.write.bind(fs)
    vi.spyOn(fs, 'write').mockImplementation(async (path, data) => {
      written.push(path)
      return write(path, data)
    })

    expect(await laidWhole(fs, HERO)).toBe(false)
    await copyTemplateAssets(fs, [HERO])

    expect(written).toEqual(['Models/Hero/pages/1.bin', 'Models/Hero/manifest.json'])
    expect(await readText(fs, 'Models/Hero/pages/0.bin')).toBe('laid before')
    expect(await laidWhole(fs, HERO)).toBe(true)
  })

  it('take a whole file left empty mid-write for a copy cut short', async () => {
    const fs = memoryFileSystem({ 'Models/Hero/manifest.json': '' })
    expect(await laidWhole(fs, HERO)).toBe(false)
  })

  it('say the Hero laid whole by its manifest', () => {
    const [hero] = HERO_ASSETS
    expect(hero && joinPath(hero.to, hero.whole)).toBe(HERO_MANIFEST)
  })
})
