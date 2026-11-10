import type { Game } from '@game'
import { describe, expect, it, vi } from 'vitest'
import { createActor } from '@/model/factory'
import type { Vec3 } from '@/model/level'
import type { ActorCore, ActorWorld } from './actors'
import type { PlayerRig } from './character'
import { attachScripts } from './sessionScripts'

/** A door volume two metres wide at the origin, which takes the player to the town. */
function door(): ActorCore {
  const made = createActor('trigger', { name: 'Door' })
  if (made.kind !== 'trigger') throw new Error('a trigger was asked')
  const actor = {
    ...made,
    extent: [1, 1, 1] satisfies Vec3,
    changeScene: { scene: 'Scenes/Ville.scene.json', start: 'Rue' },
  }
  // The volume stands at the origin, unturned: a point is where it is.
  const object = { updateWorldMatrix: () => {}, worldToLocal: (point: unknown) => point }
  return {
    id: actor.id,
    name: actor.name,
    tags: [],
    actor,
    // Only what `touches` reaches of an engine object.
    object: object as unknown as ActorCore['object'],
    start: [0, 0, 0],
    alive: true,
  }
}

/** The scripts of one door, the player's feet where `feet` says, and what the game was asked. */
async function walking() {
  let feet: Vec3 = [0, 0, 0]
  const loadScene = vi.fn()
  const vector = { x: 0, y: 0, z: 0, set: (x: number, y: number, z: number) => ({ x, y, z }) }
  const scripts = await attachScripts({
    cores: [door()],
    // Only the scratch vector the trigger check reaches.
    actorWorld: { engine: { math: { vector3: () => vector } } } as unknown as ActorWorld,
    source: { load: async () => ({}) },
    // Only `loadScene` is reached by a volume without scripts.
    game: { loadScene } as unknown as Game,
    // Only the feet and the height a trigger check reads.
    rig: { feet: () => feet, height: 1.8, handle: {} } as unknown as PlayerRig,
    log: () => {},
    handleOf: () => null,
  })
  return {
    loadScene,
    step(at: Vec3) {
      feet = at
      scripts.step(1 / 60)
    },
  }
}

describe('a volume that changes scene', () => {
  it('takes the player there as they walk in', async () => {
    const { loadScene, step } = await walking()
    step([5, 0, 0])
    step([0, 0, 0])
    expect(loadScene).toHaveBeenCalledWith('Scenes/Ville.scene.json', { start: 'Rue' })
  })

  it('takes nowhere a player who arrives standing in it, until they have left it', async () => {
    const { loadScene, step } = await walking()
    step([0, 0, 0])
    step([0.5, 0, 0])
    expect(loadScene).not.toHaveBeenCalled()
    step([5, 0, 0])
    step([0, 0, 0])
    expect(loadScene).toHaveBeenCalledOnce()
  })
})
