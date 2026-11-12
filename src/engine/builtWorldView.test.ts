import type { World } from 'trillion3d'
import { describe, expect, it, vi } from 'vitest'
import type { AssetSource } from '@/runtime/build'
import { createBuiltWorldView } from './builtWorldView'

vi.mock('@/stores/editor', () => ({ writeLog: vi.fn() }))

/** A world whose `scene.load` fails the first `failures` times. */
function fakeWorld(failures: number) {
  let left = failures
  const load = vi.fn(() =>
    left-- > 0
      ? Promise.reject(new Error('no'))
      : Promise.resolve({
          destroy: vi.fn(),
        }),
  )
  const world = { scene: { load, add: vi.fn() }, invalidate: vi.fn() }
  // as: the view calls only these members of the world.
  return { world: world as unknown as World, load }
}

const assets: AssetSource = {
  url: path => Promise.resolve(path),
  read: () => Promise.resolve(null),
}
const shown = { manifest: 'm.json', revision: 1, actors: ['a'] }
const settle = () => new Promise(resolve => setTimeout(resolve, 0))

describe('the built world in the edit view', () => {
  it('gives the actors back and asks again for a world that failed to load', async () => {
    const { world, load } = fakeWorld(1)
    const rebuild = vi.fn()
    const cover = vi.fn()
    const view = createBuiltWorldView(world, assets, rebuild, cover)

    view.show(shown)
    await settle()
    expect(view.covers('a')).toBe(false)
    expect(rebuild).toHaveBeenLastCalledWith(['a'])

    // The same build is not asked again at the next edit, nor its models rebuilt.
    rebuild.mockClear()
    view.show(shown)
    await settle()
    expect(load).toHaveBeenCalledTimes(1)
    expect(rebuild).not.toHaveBeenCalled()

    // Another build is.
    view.show({ ...shown, revision: 2 })
    await settle()
    expect(load).toHaveBeenCalledTimes(2)
    expect(view.hides('a')).toBe(true)
  })

  it('builds the models once for a new build, then only covers the meshes', async () => {
    const { world } = fakeWorld(0)
    const rebuild = vi.fn()
    const cover = vi.fn()
    const view = createBuiltWorldView(world, assets, rebuild, cover)
    view.show(shown)
    await settle()
    view.show({ ...shown, revision: 2 })
    await settle()
    // Asked at show for the actors that change; the load only covers.
    expect(rebuild).toHaveBeenCalledTimes(1)
    expect(cover).toHaveBeenCalled()
  })
})

describe('a built world that fails after it was added', () => {
  it('takes what it added away, and gives the actors their models', async () => {
    const removed = vi.fn()
    const world = {
      scene: {
        load: vi.fn(() => Promise.resolve({ destroy: removed })),
        add: vi.fn(() => {
          throw new Error('cannot add')
        }),
      },
      invalidate: vi.fn(),
    }
    const rebuild = vi.fn()
    // as: the view calls only these members of the world.
    const view = createBuiltWorldView(world as unknown as World, assets, rebuild, vi.fn())
    view.show(shown)
    await settle()

    expect(removed).toHaveBeenCalled()
    expect(view.covers('a')).toBe(false)
    expect(view.hides('a')).toBe(false)
    expect(rebuild).toHaveBeenLastCalledWith(['a'])
  })
})

describe('a built world superseded while it loads', () => {
  it('is freed, not left in memory', async () => {
    const destroyed = vi.fn()
    const resolvers: ((model: { destroy: () => void }) => void)[] = []
    const world = {
      scene: {
        load: vi.fn(() => new Promise(resolve => resolvers.push(resolve))),
        add: vi.fn(),
      },
      invalidate: vi.fn(),
    }
    // as: the view calls only these members of the world.
    const view = createBuiltWorldView(world as unknown as World, assets, vi.fn(), vi.fn())
    view.show(shown)
    await settle()
    view.show({ ...shown, revision: 2 })
    await settle()
    // The first, superseded, arrives late.
    resolvers[0]?.({ destroy: destroyed })
    await settle()

    expect(destroyed).toHaveBeenCalledTimes(1)
    expect(world.scene.add).not.toHaveBeenCalled()
  })
})
