import type { Clip, Object3D } from 'trillion3d'
import { describe, expect, it } from 'vitest'
import type { Engine } from '@/engine/loadEngine'
import { createActor } from '@/model/factory'
import { animationGraphPreset } from '@shared/domain/animationPresets'
import { createAnimators, graphReader } from './animator'
import type { AssetSource } from './build'

const GRAPH = 'Animations/hero.anim.json'

describe('graphReader', () => {
  it('reads a graph again once a read of it failed', async () => {
    let reads = 0
    const assets: AssetSource = {
      url: async path => path,
      read: async () => {
        reads += 1
        if (reads === 1) throw new Error('not written yet')
        return animationGraphPreset('character')
      },
    }
    const read = graphReader(assets)

    await expect(read(GRAPH)).rejects.toThrow('not written yet')
    await expect(read(GRAPH)).resolves.toEqual(animationGraphPreset('character'))
  })
})

describe("the game's animators", () => {
  it('make the clip a ragdoll gets up by once its model has loaded, none for another actor', async () => {
    const getUp: Clip = { name: 'GetUp', duration: 2, tracks: [] }
    const group = { children: [] as unknown[] }
    const base = createActor('model', { name: 'Hero' })
    if (base.kind !== 'model') throw new Error('a model actor')
    const actor = { ...base, source: 'Models/Hero/manifest.json' }
    // The one member the animator reads of the engine to bind a model: its mixer.
    const engine = { animation: { createMixer: () => ({}) } } as unknown as Engine
    const assets: AssetSource = { url: async path => path, read: async () => null }
    const animators = createAnimators({
      engine,
      assets,
      log: () => {},
      emit: () => {},
      // The one field `loadedIn` walks.
      models: [{ actor, object: group as unknown as Object3D }],
    })
    const made = animators.clipOf(actor.id, 'GetUp')
    // The model lands, with its own clips: the next step binds it.
    group.children.push({ name: '', children: [], animations: [getUp] })
    animators.step(0, () => null)
    await expect(made).resolves.toBe(getUp)
    await expect(animators.clipOf('nobody', 'GetUp')).resolves.toBeNull()
  })
})
