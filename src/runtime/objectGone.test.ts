import { describe, expect, it, vi } from 'vitest'
import { createActor } from '@/model/factory'
import { NO_ASSETS } from '@/testing/assets-fixtures'
import { compiledModel, testEngine as engine } from '@/testing/engine-fixtures'
import { NO_WORLD } from '@/testing/world-fixtures'
import { ownOf } from './actors'
import { buildActor } from './build'
import { leaveForGood } from './objectGone'

// The material file an object wears refuses to go, as a build freed at once without a world may.
vi.mock('./materialFiles', async importOriginal => ({
  ...(await importOriginal<typeof import('./materialFiles')>()),
  unwearMaterialFile: () => {
    throw new Error('file refused')
  },
}))

describe('an object gone for good', () => {
  // Its steps ran one after the other: the first refusal left the node hung, its model standing and
  // its own material held.
  it('goes whole though the material file it wore refuses to go, the refusal said after', () => {
    const scene = new engine.Scene()
    const object = buildActor(engine, createActor('mesh', { shape: 'box' }), NO_ASSETS, {
      editor: false,
      world: NO_WORLD,
    })
    scene.add(object)
    const { model, destroyed } = compiledModel()
    object.add(model)
    const own = ownOf(object)
    if (!own) throw new Error('a mesh wearing its own material')
    const freed = vi.spyOn(own, 'dispose')

    expect(() => leaveForGood(object, undefined, [own])).toThrow('file refused')
    expect(object.parent).toBeNull()
    expect(destroyed).toHaveBeenCalledOnce()
    expect(freed).toHaveBeenCalledOnce()
  })
})
