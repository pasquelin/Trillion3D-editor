import { describe, expect, it } from 'vitest'
import { staleActors } from '@/features/level/builtWorld'
import { createActor, emptyLevel, meshActor } from '@/model/factory'
import type { ActorOf, Level } from '@/model/level'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { sceneWorldOf, worldSettingsOf } from './sceneWorld'
import { sceneHlodFolder, worldActorsIn, worldSources } from './worldFile'

/** A model actor of `Models/<name>`, at `x` under `parentId`. */
function model(id: string, name: string, x = 0, parentId: string | null = null): ActorOf<'model'> {
  const made = createActor('model', { name })
  if (made.kind !== 'model') throw new Error('createActor made no model')
  return {
    ...made,
    id,
    parentId,
    source: `Models/${name}/native/full/manifest.json`,
    transform: { position: [x, 0, 0], rotation: [0, 90, 0], scale: [1, 1, 1] },
  }
}

/** A group 10 m out, the tower under it. */
const block = { ...createActor('group', { name: 'Block' }), id: 'block' }

const scene = (...actors: Level['actors']): Level => ({ ...emptyLevel('Main'), actors })

const files = () =>
  memoryFileSystem({
    'Models/Tower.glb': 'glb',
    'Models/Shop.glb': 'glb',
    'Models/Kiosk.gltf': '{}',
  })

describe('a scene as one world', () => {
  it('places each model actor by its source, under its id, where it stands in the world', async () => {
    const level = scene(
      { ...block, transform: { ...block.transform, position: [10, 0, 0] } },
      model('tower', 'Tower', 5, 'block'),
      model('shop', 'Shop', -3),
    )
    const built = await sceneWorldOf(files(), level)
    const actors = worldActorsIn(built.world)

    expect(actors.map(actor => [actor.id, actor.source])).toEqual([
      ['tower', 'Models/Tower.glb'],
      ['shop', 'Models/Shop.glb'],
    ])
    // Under its group moved 10 m: 15 m out, turned a quarter about y.
    expect(actors[0]?.translation).toEqual([15, 0, 0])
    expect(actors[0]?.rotation.map(n => Math.round(n * 1000) / 1000)).toEqual([0, 0.707, 0, 0.707])
    expect(worldSources(built.world)).toEqual(['Models/Tower.glb', 'Models/Shop.glb'])
    expect(built.options.hlod).toEqual({})
  })

  it('leaves out, with the reason, what it cannot place', async () => {
    const hidden = { ...model('hidden', 'Shop'), visible: false }
    // A mesh wearing a material graph is left out as any mesh is.
    const rust = { ...meshActor('box', 'Rust'), materialFile: 'Materials/Rust.mtlx' }
    const level = scene(meshActor('box', 'Crate'), rust, hidden, model('lost', 'Nowhere'))
    const built = await sceneWorldOf(files(), level)

    expect(built.actors).toEqual([])
    expect(built.leftOut.map(one => one.reason)).toEqual(['mesh', 'mesh', 'hidden', 'unsourced'])
  })

  it('writes an actor’s rule under the world’s names, its layer as hlod', () => {
    expect(
      worldSettingsOf({ hlodLayer: 'HLOD/Far.hlod.json', hlodInclude: false, runtimeGrid: null }),
    ).toEqual({ hlod: 'HLOD/Far.hlod.json', hlodInclude: false })
    expect(worldSettingsOf(undefined)).toBeUndefined()
  })

  it('is built beside its scene', () => {
    expect(sceneHlodFolder('Scenes/City/Main.scene.json')).toBe('Scenes/City/Main_HLOD')
  })
})

describe('a scene’s built world', () => {
  it('says which of its actors changed since', async () => {
    const level = scene(model('tower', 'Tower', 5), model('shop', 'Shop'))
    const entries = worldActorsIn((await sceneWorldOf(files(), level)).world)
    expect(staleActors(level, entries)).toEqual([])

    const after = scene(model('tower', 'Tower', 6))
    expect(staleActors(after, entries)).toEqual(['tower', 'shop'])

    const swapped = scene({ ...model('tower', 'Shop', 5), id: 'tower' }, model('shop', 'Shop'))
    expect(staleActors(swapped, entries)).toEqual(['tower'])
  })
})
