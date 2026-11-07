import { describe, expect, it } from 'vitest'
import { patchedActor } from './edits'
import { createActor, emptyLevel, lightActor, meshActor } from './factory'
import { parseLevel } from './level'
import { playerStartOf } from './playerStart'

describe('what a level hangs', () => {
  const parsed = (skybox: unknown) => {
    const { settings, ...rest } = emptyLevel('Old')
    return parseLevel({ ...rest, settings: { ...settings, skybox } })
  }

  it('leaves a level saved before it as it was: nothing is added to its file', () => {
    const saved = emptyLevel('Old')
    const read = parseLevel(JSON.parse(JSON.stringify(saved)))
    expect(read.ok && 'skybox' in read.level.settings).toBe(false)
    expect(read.ok && JSON.stringify(read.level)).toBe(JSON.stringify(saved))
  })

  it('takes a project path, or null for nothing', () => {
    const named = parsed('Skyboxes/Dusk.gltf')
    expect(named.ok && named.level.settings.skybox).toBe('Skyboxes/Dusk.gltf')
    const none = parsed(null)
    expect(none.ok && none.level.settings.skybox).toBeNull()
  })

  it('refuses what names nothing', () => {
    expect(parsed('').ok).toBe(false)
    expect(parsed(3).ok).toBe(false)
  })
})

describe('a scene saved before the material kinds, the rect light and the camera optics', () => {
  it('still opens, every new field left to its default', () => {
    const saved = {
      ...emptyLevel('Old'),
      actors: [
        {
          id: 'a',
          name: 'Floor',
          parentId: null,
          transform: { position: [0, 0, 0], rotation: [-90, 0, 0], scale: [1, 1, 1] },
          visible: true,
          tags: [],
          components: [],
          kind: 'mesh',
          shape: 'plane',
          size: { width: 4, height: 4 },
          material: { color: '#b8c4d6', roughness: 0.6, metalness: 0, map: 'Images/Tile.png' },
          castShadow: true,
          physics: 'none',
        },
        {
          id: 'b',
          name: 'Lamp',
          parentId: null,
          transform: { position: [0, 3, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
          visible: true,
          tags: [],
          components: [],
          kind: 'light',
          light: 'spot',
          color: '#ffffff',
          intensity: 25,
          distance: 0,
          angle: 30,
          castShadow: true,
        },
        {
          id: 'c',
          name: 'Camera',
          parentId: null,
          transform: { position: [0, 2, 6], rotation: [0, 0, 0], scale: [1, 1, 1] },
          visible: true,
          tags: [],
          components: [],
          kind: 'camera',
          fov: 60,
          main: true,
        },
      ],
    }

    const parsed = parseLevel(JSON.parse(JSON.stringify(saved)))

    expect(parsed.ok).toBe(true)
    const [floor, lamp, camera] = parsed.ok ? parsed.level.actors : []
    expect(floor?.kind === 'mesh' && floor.material.kind).toBeUndefined()
    expect(lamp?.kind === 'light' && lamp.innerAngle).toBeUndefined()
    expect(camera?.kind === 'camera' && camera.projection).toBeUndefined()
  })
})

describe('an actor patched', () => {
  it('takes a map off when the nested field is set to null', () => {
    const crate = meshActor('box', 'Crate')
    const dressed = patchedActor(crate, { material: { normalMap: 'Images/N.png' } })

    const bare = patchedActor(dressed, { material: { normalMap: null } })

    expect(bare.kind === 'mesh' && 'normalMap' in bare.material).toBe(false)
    expect(bare.kind === 'mesh' && bare.material.color).toBe(crate.material.color)
  })

  it('refuses a tiling past the studio’s bounds', () => {
    expect(() =>
      patchedActor(meshActor('box', 'Crate'), { material: { tilesPerMetre: 0 } }),
    ).toThrow()
  })

  it('takes a rect light and an orthographic camera', () => {
    const panel = patchedActor(createActor('light'), { light: 'rectArea' })
    const plan = patchedActor(createActor('camera'), {
      projection: 'orthographic',
      orthoHeight: 20,
    })

    expect(panel.kind === 'light' && panel.light).toBe('rectArea')
    expect(plan.kind === 'camera' && plan.orthoHeight).toBe(20)
  })
})

describe('a light’s unit', () => {
  it('is physical for a new light: 8 candelas reaching 10 m for a lamp, 10 lux for the sun', () => {
    const bulb = lightActor('point', 'Bulb')
    const sun = lightActor('directional', 'Sun')

    expect([bulb.intensity, bulb.distance, bulb.engine?.light?.intensityUnits]).toEqual([
      8,
      10,
      'candelas',
    ])
    expect([sun.intensity, sun.engine]).toEqual([10, undefined])
  })

  it('follows a light turned into another type, the patch’s own unit first', () => {
    const lamp = patchedActor(lightActor('directional', 'Sun'), { light: 'spot' })
    const sun = patchedActor(lightActor('rectArea', 'Panel'), { light: 'directional' })
    const chosen = patchedActor(lightActor('directional', 'Sun'), {
      light: 'point',
      engine: { light: { intensityUnits: 'lumens' } },
    })

    expect(lamp.engine?.light?.intensityUnits).toBe('candelas')
    expect(sun.engine?.light).toEqual({})
    expect(chosen.engine?.light?.intensityUnits).toBe('lumens')
  })
})

describe('the Player Start the game begins at', () => {
  it('is the one whose label the scene names, else the first', () => {
    const level = emptyLevel('Main')
    const first = patchedActor(createActor('playerStart'), { label: 'A' })
    const second = patchedActor(createActor('playerStart'), { label: 'B' })
    const scene = { ...level, actors: [first, second] }

    expect(playerStartOf(scene)?.id).toBe(first.id)
    const chosen = {
      ...scene,
      settings: { ...scene.settings, player: { ...scene.settings.player, start: 'B' } },
    }
    expect(playerStartOf(chosen)?.id).toBe(second.id)
  })
})
