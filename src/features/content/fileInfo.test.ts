import { describe, expect, it } from 'vitest'
import { projectAssets } from '@/project/references'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { walkFiles } from '@/vfs/types'
import { actorAssets, actorCites, fileInfoOf } from './fileInfo'
import { fileInfoSectionsOf } from './FileInfoWindow/sections'

const HERO = 'Models/Hero/native/full/manifest.json'
const HERO_ACTOR = { id: 'hero', source: HERO, components: [{ props: { source: 'Scripts/A.ts' } }] }

function project() {
  return memoryFileSystem({
    'Scenes/Main.scene.json': JSON.stringify({ actors: [HERO_ACTOR] }),
    [HERO]: '{}',
    'Models/Hero/native/full/objects/1.bin': new Uint8Array(100),
    'Scripts/A.ts': "export const sound = 'Audio/hit.wav'",
    'Audio/hit.wav': new Uint8Array(40),
    'Images/unused.png': new Uint8Array(8),
  })
}

const NOTHING_HELD = new Map<string, unknown>()

describe("a file's information", () => {
  it('says who uses a file, what it uses, and what it weighs with that', async () => {
    const info = await fileInfoOf(project(), 'Scripts/A.ts', NOTHING_HELD)

    expect(info).toMatchObject({
      path: 'Scripts/A.ts',
      kind: 'file',
      type: 'script',
      usedBy: [{ path: 'Scenes/Main.scene.json', type: 'level' }],
      uses: [{ path: 'Audio/hit.wav', type: 'audio', bytes: 40 }],
    })
    expect(info?.totalBytes).toBe((info?.bytes ?? 0) + 40)
  })

  /** Any path inside a compiled model answers for the model, which weighs its whole folder. */
  it('answers for a model by its folder, whatever path inside it is asked', async () => {
    const info = await fileInfoOf(project(), HERO, NOTHING_HELD)

    expect(info).toMatchObject({ path: 'Models/Hero', kind: 'folder', type: 'model', bytes: 102 })
    expect(info?.usedBy.map(use => use.path)).toEqual(['Scenes/Main.scene.json'])
  })

  it('gives a plain folder its facts alone, and nothing for a path that is not there', async () => {
    const folder = await fileInfoOf(project(), 'Images', NOTHING_HELD)

    expect(folder).toMatchObject({ type: 'folder', bytes: null, usedBy: [], uses: [] })
    expect(fileInfoSectionsOf({ type: 'folder', document: false, uses: [] })).toEqual(['general'])
    expect(await fileInfoOf(project(), 'Nowhere.png', NOTHING_HELD)).toBeNull()
  })

  /** Only a document cites: a picture has no « what it uses » run to show empty. */
  it('reads who uses any file, and what it uses for a document alone', async () => {
    const picture = await fileInfoOf(project(), 'Images/unused.png', NOTHING_HELD)
    const script = await fileInfoOf(project(), 'Scripts/A.ts', NOTHING_HELD)

    expect(picture && fileInfoSectionsOf(picture)).toEqual(['general', 'uses'])
    expect(script && fileInfoSectionsOf(script)).toEqual([
      'general',
      'uses',
      'dependencies',
      'sizeMap',
    ])
  })
})

describe('the assets an actor is made of', () => {
  it('lists every project file an actor names, its model as one asset', async () => {
    const assets = projectAssets(await walkFiles(project()))

    expect(actorAssets(assets, HERO_ACTOR)).toEqual(['Models/Hero', 'Scripts/A.ts'])
  })

  it('knows synchronously whether an actor names an entry of the browser', () => {
    expect(actorCites(HERO_ACTOR, { path: 'Models/Hero', manifest: HERO })).toBe(true)
    expect(actorCites(HERO_ACTOR, { path: 'Scripts/A.ts' })).toBe(true)
    expect(actorCites(HERO_ACTOR, { path: 'Audio/hit.wav' })).toBe(false)
  })
})
