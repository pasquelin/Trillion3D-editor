import { describe, expect, it } from 'vitest'
import { createActor, emptyLevel, meshActor } from '@/model/factory'
import type { Actor, LevelSettings } from '@/model/level'
import { grassType } from '@/features/foliage/foliageDefaults'
import { scatterLayer } from '@/shared/domain/scatter'
import { reliefLayer } from '@/shared/domain/world'
import { avatarFileOf, avatarText } from '@/model/avatar'
import { useProjectStore } from '@/stores/project'
import { ofKind } from '@/testing/actor-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { projectContents, usedFor, usesOf } from './moduleUsage'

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
      { use: 'ragdollAssets', count: 0 },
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

describe('what a project uses the effects for', () => {
  // Without them the picture has no bloom nor depth of field: the settings and the focus stay.
  it('counts the scenes with a bloom or a depth of field, and the cameras that focus', () => {
    const camera = createActor('camera')
    if (camera.kind !== 'camera') throw new Error('a camera actor')
    const focusing = (focusMethod: string): Actor => ({ ...camera, cine: { focusMethod } })
    // A flat camera has no lens, whatever its focus names.
    const flat: Actor = { ...camera, projection: 'orthographic', cine: { focusMethod: 'manual' } }
    const set = (post: LevelSettings['post']) => {
      const level = levelOf([])
      return { ...level, settings: { ...level.settings, post } }
    }
    const project = {
      levels: [
        set({ bloom: { intensity: 2 }, depthOfField: { aperture: 2 } }),
        set({ bloom: {}, exposure: 2 }),
        set({ bloomKernel: 'Images/Star.hdr' }),
        set({ vignette: 0, motionBlur: { amount: 0.5 } }),
        levelOf([focusing('manual'), focusing('tracking'), focusing('disable'), camera, flat]),
      ],
      files: [],
    }

    expect(usesOf('effects', project)).toEqual([
      { use: 'bloomScenes', count: 3 },
      { use: 'blurScenes', count: 1 },
      { use: 'focusScenes', count: 1 },
      { use: 'focusCameras', count: 2 },
    ])
    expect(usedFor(['effects'], { levels: [set({ exposure: 2 })], files: [] })).toEqual([])
  })
})

describe('what a project uses the animation for', () => {
  // Without it nothing plays: its players, models, lenses and files stay, saved.
  it('counts the scenes with a sequence player, its animated models and lenses, its files', () => {
    const player = createActor('sequencePlayer')
    const walker = ofKind('model', { animation: { mode: 'asset', clip: 'Walk' } })
    const lensed = ofKind('camera', { cine: { focalLength: 35 } })
    // A flat camera has no lens, whatever it names.
    const flat = ofKind('camera', { cine: { focalLength: 35 }, projection: 'orthographic' })
    const project = {
      levels: [
        levelOf([player, player, walker, lensed]),
        levelOf([createActor('model'), createActor('camera'), flat]),
        levelOf([player]),
      ],
      files: [
        'Sequences/Intro.seq.json',
        'Animations/Hero.anim.json',
        'Animations/Run.glb',
        'Models/Tree.glb',
        'Images/Wall.png',
      ],
    }

    expect(usesOf('animation', project)).toEqual([
      { use: 'sequencePlayers', count: 2 },
      { use: 'sequences', count: 1 },
      { use: 'animatedModels', count: 1 },
      { use: 'animationGraphs', count: 1 },
      { use: 'motions', count: 1 },
      { use: 'filmCameras', count: 1 },
    ])
    expect(usedFor(['animation'], { levels: [levelOf([flat])], files: [] })).toEqual([])
  })

  // A project whose only animated thing was the player's avatar: switched off unasked, the
  // character froze.
  it('counts the animated models of its avatars, read from their files', async () => {
    const feet = ofKind('mesh', { name: 'Feet' })
    const look = ofKind('model', {
      parentId: feet.id,
      animation: { mode: 'asset', clip: 'Idle' },
    })
    const hero = avatarText(avatarFileOf('Hero', [feet, look]))
    useProjectStore.setState({
      fs: memoryFileSystem({
        'Avatars/Hero.avatar.json': hero,
        'Avatars/Broken.avatar.json': '{',
        'Scenes/Main.scene.json': JSON.stringify(levelOf([createActor('model')])),
      }),
    })
    try {
      const contents = await projectContents()

      expect(contents.avatarActors).toHaveLength(2)
      expect(usedFor(['animation'], contents)).toEqual([
        { name: 'animation', uses: [{ use: 'animatedModels', count: 1 }] },
      ])
    } finally {
      useProjectStore.setState({ fs: null })
    }
  })
})
