import { describe, expect, it } from 'vitest'
import { createActor, createComponent, meshActor } from '@/model/factory'
import type { Actor } from '@/model/level'
import { projectAssets } from '@/project/references'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { walkFiles } from '@/vfs/types'
import { actorCites, actorFiles, browsedFiles } from './actorFiles'

const HERO = 'Models/Hero/native/full/manifest.json'
const AVATAR = 'Avatars/Runner.avatar.json'

const assetsNow = async () =>
  projectAssets(
    await walkFiles(
      memoryFileSystem({
        [HERO]: '{}',
        'Models/Hero/Hero.glb': new Uint8Array(8),
        'Models/Car.glb': new Uint8Array(8),
        'Scripts/Path.ts': 'export {}',
        [AVATAR]: '{}',
      }),
    ),
  )

// Unannotated: the spread of every kind of actor would refuse a model's own `source`.
const hero = {
  ...createActor('model', { name: 'Hero' }),
  source: HERO,
  components: [
    createComponent('script', { source: 'Scripts/Path.ts' }),
    createComponent('script', { source: 'Scripts/Gone.ts' }),
  ],
}
const start = createActor('playerStart', { name: 'PlayerStart' })
/** A mesh of a model open as a scene, its maps pictures inside model files. */
const mesh = meshActor('box', 'Logo')
const logo: Actor = {
  ...mesh,
  material: {
    ...mesh.material,
    map: 'Models/Hero/Hero.glb#images/0.png',
    normalMap: 'Models/Car.glb#images/2.png',
    roughnessMap: 'Models/Gone.glb#images/1.png',
  },
}

describe('the files an actor is made of', () => {
  it('names a model by its folder and a module by its path, a missing file never', async () => {
    expect(actorFiles(await assetsNow(), hero, undefined).sort()).toEqual([
      'Models/Hero',
      'Scripts/Path.ts',
    ])
  })

  it('gives a Player Start the avatar the scene spawns there, and no other actor', async () => {
    const assets = await assetsNow()

    expect(actorFiles(assets, start, AVATAR)).toEqual([AVATAR])
    expect(actorFiles(assets, hero, AVATAR)).not.toContain(AVATAR)
    expect(actorFiles(assets, start, undefined)).toEqual([])
  })

  // The game mode names it a file: a menu opened before the project's files are read offers it.
  it('gives a Player Start its avatar before the files are read, and nothing else yet', async () => {
    expect(actorFiles(null, start, AVATAR)).toEqual([AVATAR])
    expect(actorFiles(null, hero, undefined)).toEqual([])
    // Read, an avatar that is not there is no file of the start.
    expect(actorFiles(await assetsNow(), start, 'Avatars/Gone.avatar.json')).toEqual([])
  })

  it('names a picture inside a model as itself while its model file is there', async () => {
    const assets = await assetsNow()

    expect(actorFiles(assets, logo, undefined)).toEqual([
      'Models/Hero/Hero.glb#images/0.png',
      'Models/Car.glb#images/2.png',
    ])
    // The Content Browser lists the model holding it: a compiled one by its folder.
    expect(browsedFiles(assets, logo, undefined)).toEqual(['Models/Hero', 'Models/Car.glb'])
  })
})

describe('whether an actor uses an entry of the Content Browser', () => {
  const model = { path: 'Models/Hero', manifest: HERO }

  it('knows it from the strings alone, by the rule ⌘B lists them', () => {
    expect(actorCites(hero, model, undefined)).toBe(true)
    expect(actorCites(hero, { path: 'Scripts/Path.ts' }, undefined)).toBe(true)
    expect(actorCites(hero, { path: 'Audio/hit.wav' }, undefined)).toBe(false)
  })

  it('counts a picture inside a model as the model, and a Player Start’s avatar', () => {
    expect(actorCites(logo, model, undefined)).toBe(true)
    expect(actorCites(logo, { path: 'Models/Car.glb' }, undefined)).toBe(true)
    expect(actorCites(start, { path: AVATAR }, AVATAR)).toBe(true)
    expect(actorCites(hero, { path: AVATAR }, AVATAR)).toBe(false)
  })
})
