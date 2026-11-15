import { describe, expect, it } from 'vitest'
import { createActor, emptyLevel, meshActor } from '@/model/factory'
import type { Actor, LevelSettings } from '@/model/level'
import { grassType } from '@/features/foliage/foliageDefaults'
import { scatterLayer } from '@/shared/domain/scatter'
import { reliefLayer } from '@/shared/domain/world'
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

    expect(usesOf('stats', bare)).toEqual([])
    expect(usedFor(['stats', 'physics'], bare)).toEqual([])
  })
})

describe('what a project uses the sky for', () => {
  const sceneOf = (settings: Partial<LevelSettings>) => {
    const level = emptyLevel('Main')
    return { ...level, settings: { ...level.settings, ...settings } }
  }

  // Without it a scene shows its colour: the sky's parts and what hangs behind them go dark.
  it('counts the scenes under a sky, those with a picture hung, and the sky files', () => {
    const project = {
      levels: [
        sceneOf({ sky: true }),
        sceneOf({ sky: false, skybox: 'Skyboxes/Dusk.gltf' }),
        sceneOf({ sky: false }),
      ],
      files: ['Skyboxes/Dusk.gltf', 'Images/Wall.png'],
    }

    expect(usesOf('sky', project)).toEqual([
      { use: 'skies', count: 1 },
      { use: 'hungSkies', count: 1 },
      { use: 'skyFiles', count: 1 },
    ])
    expect(usedFor(['sky'], { levels: [sceneOf({ sky: false })], files: [] })).toEqual([])
  })
})

describe('what a project uses the particles for', () => {
  // Without them no effect plays: the actors and the files stay, saved.
  it('counts the effects of every scene and the particle system files', () => {
    const fire = createActor('particleEffect')
    const project = {
      levels: [levelOf([fire, meshActor('box', 'Prop')]), levelOf([fire, fire])],
      files: ['Effects/Fire.particles.json', 'Effects/Smoke.particles.json', 'Images/Wall.png'],
    }

    expect(usesOf('particles', project)).toEqual([
      { use: 'effects', count: 3 },
      { use: 'particleSystems', count: 2 },
    ])
    expect(usedFor(['particles'], { levels: [levelOf([])], files: [] })).toEqual([])
  })
})

describe('what a project uses the terrain for', () => {
  // Without it a scene has no ground of its own: its terrains, scatters and grass stay, saved.
  it('counts the scenes with a terrain, those with a scatter layer and those with grass', () => {
    const hills = reliefLayer({ assetId: 'Terrain/Hills/height.exr' }, { id: 'hills' })
    const rocks = scatterLayer({ id: 'rocks' })
    const grass = grassType({ id: 'grass' })
    const project = {
      levels: [
        { ...levelOf([]), world: { layers: [hills, rocks] } },
        { ...levelOf([]), world: { layers: [hills] } },
        { ...levelOf([]), foliage: { types: [], volumes: [], grass: [grass] } },
        levelOf([]),
      ],
      files: [],
    }

    expect(usesOf('terrain', project)).toEqual([
      { use: 'landscapes', count: 2 },
      { use: 'scatters', count: 1 },
      { use: 'grass', count: 1 },
    ])
    expect(usedFor(['terrain'], { levels: [levelOf([])], files: [] })).toEqual([])
  })
})
