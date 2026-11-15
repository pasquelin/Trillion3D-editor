import { describe, expect, it } from 'vitest'
import { createActor, emptyLevel, meshActor } from '@/model/factory'
import type { Actor } from '@/model/level'
import { usedFor, usesOf } from './moduleUsage'

const levelOf = (actors: Actor[]) => ({ ...emptyLevel('Main'), actors })

describe('what a project uses the physics for', () => {
  it('counts its bodies and its machines, a mesh with no physics none of them', () => {
    const car: Actor = {
      ...meshActor('box', 'Car'),
      physics: 'dynamic',
      engine: { vehicle: { kind: 'car', wheels: [] } },
    }
    const plane: Actor = { ...meshActor('box', 'Plane'), physics: 'dynamic', aircraft: {} }
    const wall: Actor = { ...meshActor('box', 'Wall'), physics: 'static' }
    const prop = meshActor('box', 'Prop')
    const project = { levels: [levelOf([car, plane]), levelOf([wall, prop])], files: [] }

    expect(usesOf('physics', project)).toEqual([
      { use: 'bodies', count: 3 },
      { use: 'constraints', count: 0 },
      { use: 'machines', count: 2 },
      { use: 'ragdolls', count: 0 },
      { use: 'physicsAssets', count: 0 },
      { use: 'characters', count: 0 },
    ])
  })

  // Without the physics the player's character stands still: switching it off says so.
  it('counts the Player Starts of every scene, where a character walks', () => {
    const start = createActor('playerStart')
    const project = { levels: [levelOf([start]), levelOf([start, start])], files: [] }

    expect(usedFor(['physics'], project)).toEqual([
      { name: 'physics', uses: [{ use: 'characters', count: 3 }] },
    ])
  })

  it('leaves out a module with no known use, and one the project does not use', () => {
    const bare = { levels: [levelOf([meshActor('box', 'Prop')])], files: [] }

    expect(usesOf('sky', bare)).toEqual([])
    expect(usedFor(['sky', 'physics'], bare)).toEqual([])
  })
})
