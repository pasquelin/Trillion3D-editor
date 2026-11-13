import type { LoadedModel, Material, Object3D, World } from 'trillion3d'
import { describe, expect, it, vi } from 'vitest'
import { patchedActor } from '@/model/edits'
import { createActor, emptyLevel } from '@/model/factory'
import { newMaterial } from '@/model/materialAsset'
import { isMesh } from '@/runtime/actors'
import { createLevelSync } from '@/runtime/levelSync'
import { NO_ASSETS } from '@/testing/assets-fixtures'
import { compiledModel, testEngine as engine } from '@/testing/engine-fixtures'
import { framedWorld } from '@/testing/world-fixtures'
import { closeViewport } from './viewportClose'

const settle = () => new Promise(resolve => setTimeout(resolve, 0))

function wornBy(object: Object3D | null): Material {
  const material = object && isMesh(object) ? object.material : null
  if (!material || Array.isArray(material)) throw new Error('not a mesh wearing one material')
  return material
}

describe('a viewport closed', () => {
  // Left on, a post-process material file's wearer outlived the world, and was built again against
  // it on every later edit of the file; a mesh's, its node never destroyed, too; a sequence's
  // previewed spawnable stayed in a world that was gone, a model landing on it later.
  it('lets go of its post, its previews and its sky, then of its world, then of its level', () => {
    const order: string[] = []
    const said = (part: string) => () => void order.push(part)
    // `as`: what `disposeWorld` reaches of a world whose lights read nothing.
    const world = { dispose: said('world'), scene: {} } as unknown as World

    closeViewport(
      {
        post: { undo: said('post') },
        standIns: { close: said('previews') },
        levelSync: { close: said('level') },
        levelSky: { dispose: said('sky') },
      },
      world,
    )

    expect(order).toEqual(['post', 'previews', 'sky', 'world', 'level'])
  })

  it('lets go of its world and its level even when a part refuses, then says what refused', () => {
    const order: string[] = []
    const said = (part: string) => () => void order.push(part)
    // `as`: what `disposeWorld` reaches of a world whose lights read nothing.
    const world = { dispose: said('world'), scene: {} } as unknown as World
    const refused = () => {
      throw new Error('sky refused')
    }

    expect(() =>
      closeViewport(
        {
          post: { undo: said('post') },
          standIns: { close: said('previews') },
          levelSync: { close: said('level') },
          levelSky: { dispose: refused },
        },
        world,
      ),
    ).toThrow('sky refused')
    expect(order).toEqual(['post', 'previews', 'world', 'level'])
  })

  // A post that refused skipped the previews and the level: their wearers outlived the world.
  it('lets go of every later part when an earlier one refuses, then says the first refusal', () => {
    const order: string[] = []
    const said = (part: string) => () => void order.push(part)
    // `as`: what `disposeWorld` reaches of a world whose lights read nothing.
    const world = { dispose: said('world'), scene: {} } as unknown as World
    const refused = (part: string) => () => {
      throw new Error(`${part} refused`)
    }

    expect(() =>
      closeViewport(
        {
          post: { undo: refused('post') },
          standIns: { close: refused('previews') },
          levelSync: { close: said('level') },
          levelSky: { dispose: said('sky') },
        },
        world,
      ),
    ).toThrow('post refused')
    expect(order).toEqual(['sky', 'world', 'level'])
  })
})

describe("a viewport's level closed with it", () => {
  // A world whose dispose refused let go of none of its models nor its lights' files, and the
  // level left them to it all the same: no one freed them.
  it('destroys its models itself when its world refused to be disposed', async () => {
    const { world: frames } = framedWorld()
    const scene = new engine.Scene()
    const root = engine.object.group()
    scene.add(root)
    const held = {
      ...frames,
      scene,
      dispose: () => {
        throw new Error('world refused')
      },
    }
    const statueModel = compiledModel()
    const models = {
      load: async (): Promise<LoadedModel> => {
        scene.add(statueModel.model)
        return statueModel.model
      },
    }
    const levelSync = createLevelSync(engine, models, root, NO_ASSETS, {
      editor: true,
      world: held,
    })
    const made = createActor('model', {})
    if (made.kind !== 'model') throw new Error('a model actor')
    levelSync.sync({
      ...emptyLevel('Test'),
      actors: [{ ...made, source: 'Models/Statue/manifest.json' }],
    })
    await levelSync.idle()

    expect(() =>
      closeViewport(
        {
          post: { undo: () => {} },
          standIns: { close: () => {} },
          levelSync,
          levelSky: { dispose: () => {} },
        },
        // `as`: what `disposeWorld` and the level's objects reach of a world.
        held as unknown as World,
      ),
    ).toThrow('world refused')
    expect(statueModel.destroyed).toHaveBeenCalledOnce()
  })

  // Each object queued what it read for a frame of a world about to go, asking for one, and
  // destroyed its model, which the world's dispose lets go of with the rest.
  it('frees its materials at once, asks no frame, and leaves its models to the world', async () => {
    const { world: frames } = framedWorld()
    const scene = new engine.Scene()
    const root = engine.object.group()
    scene.add(root)
    const disposed = vi.fn()
    const held = { ...frames, scene, dispose: disposed }
    const statueModel = compiledModel()
    const models = {
      load: async (): Promise<LoadedModel> => {
        scene.add(statueModel.model)
        return statueModel.model
      },
    }
    const files = {
      url: async (path: string) => path,
      read: async () => newMaterial({ color: '#ffffff', roughness: 0.5, metalness: 0 }),
    }
    const levelSync = createLevelSync(engine, models, root, files, { editor: true, world: held })
    const crate = patchedActor(createActor('mesh', { shape: 'box' }), {
      materialFile: 'Materials/White.mtlx',
    })
    const ball = createActor('mesh', { shape: 'sphere' })
    const made = createActor('model', {})
    if (made.kind !== 'model') throw new Error('a model actor')
    const statue = { ...made, source: 'Models/Statue/manifest.json' }
    levelSync.sync({ ...emptyLevel('Test'), actors: [crate, ball, statue] })
    const crateOwn = wornBy(levelSync.objectOf(crate.id))
    await vi.waitFor(() => expect(wornBy(levelSync.objectOf(crate.id))).not.toBe(crateOwn))
    await levelSync.idle()
    await settle()
    const file = vi.spyOn(wornBy(levelSync.objectOf(crate.id)), 'dispose')
    const own = vi.spyOn(wornBy(levelSync.objectOf(ball.id)), 'dispose')
    const asked = vi.spyOn(held, 'invalidate')

    closeViewport(
      {
        post: { undo: () => {} },
        standIns: { close: () => {} },
        levelSync,
        levelSky: { dispose: () => {} },
      },
      // `as`: what `disposeWorld` and the level's objects reach of a world.
      held as unknown as World,
    )

    expect(disposed).toHaveBeenCalledOnce()
    expect(asked).not.toHaveBeenCalled()
    expect(statueModel.destroyed).not.toHaveBeenCalled()
    expect(file).toHaveBeenCalledOnce()
    expect(own).toHaveBeenCalledOnce()
  })
})
