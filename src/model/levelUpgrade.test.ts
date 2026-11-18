import { describe, expect, it } from 'vitest'
import { DEG } from '@shared/vec3'
import { patchedActor } from './edits'
import { createActor, emptyLevel } from './factory'
import { armOfSeat } from '@/runtime/character'
import { parseLevel, type Actor, type Level, type Vec3 } from './level'
import { partsOf, upgradedPlayer, upgradedScene } from './levelUpgrade'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { readDocument } from './documentNames'
import { Project, PROJECT_FILE } from './project'
import { worldTransformOf } from './playerGround'

/**
 * A scene of version 2 holding `player` as it was written then, its actors `actors`, read in a
 * project playing `projectMode` where the scene names none.
 */
function written(
  player: Record<string, unknown>,
  actors: Actor[] = [],
  projectMode?: string,
): Level {
  const level = emptyLevel('Old')
  const raw = { ...level, version: 2, actors, settings: { ...level.settings, player } }
  const parsed = parseLevel(upgradedScene(raw, projectMode).level)
  if (!parsed.ok) throw new Error(parsed.error)
  return parsed.level
}

const close = (actual: readonly number[] | undefined, expected: number[]) =>
  expected.forEach((value, axis) => expect(actual?.[axis]).toBeCloseTo(value, 5))

/** Where the actor `id` of `level` stands in the world. */
const worldOf = (level: Level, id: string) => {
  const actor = level.actors.find(one => one.id === id)
  return actor && worldTransformOf(level, actor).position
}

/** Where the actor `id` of `level` stands in its start's frame, the start 4 m along +Z. */
const inStartOf = (level: Level, id: string): Vec3 => {
  const [x, y, z] = worldOf(level, id) ?? [0, 0, 0]
  return [x, y, z - 4]
}

describe('a player written before the character fields', () => {
  it('holds its moves, body and look as the engine’s character fields, angles in radians', () => {
    const player = upgradedPlayer({
      mode: 'firstPerson',
      walkSpeed: 4,
      jumps: 2,
      eyeHeight: 1.7,
      maxSlope: 45,
      minPitch: -60,
      start: 'Door',
    })
    expect(player).toMatchObject({ mode: 'firstPerson', start: 'Door' })
    expect(player).toHaveProperty('character.walkSpeed', 4)
    expect(player).toHaveProperty('character.jumpMaxCount', 2)
    expect(player).toHaveProperty('character.eyeHeight', 1.7)
    expect(player).not.toHaveProperty('walkSpeed')
  })

  it('keeps a patch’s null as « back to the default », and what the character holds wins', () => {
    expect(upgradedPlayer({ walkSpeed: null, character: { jumpSpeed: 3 }, jumpSpeed: 9 })).toEqual({
      character: { walkSpeed: null, jumpSpeed: 3 },
    })
  })
})

describe('a scene on foot whose follow camera was numbers', () => {
  it('stands its camera where the arm put the camera, the lag and collision its arm camera’s', () => {
    const start = { ...createActor('playerStart'), id: 'start' }
    const arm = { ...createActor('group', { name: 'SpringArm' }), id: 'arm', parentId: 'start' }
    const camera = { ...createActor('camera'), id: 'cam', parentId: 'arm' }
    const level = written(
      {
        mode: 'thirdPerson',
        camera: { distance: 4, height: 1.6, lag: 0.08, collision: false },
      },
      [start, arm, camera],
    )
    expect(level.settings.player.camera).toBeUndefined()
    expect(level.settings.player.character).toBeUndefined()
    const spring = level.actors.find(actor => actor.id === 'arm')
    if (spring?.kind !== 'armCamera') throw new Error('no arm camera')
    expect(spring.character).toMatchObject({ armCollision: false, armLength: 4 })
    expect(spring.character?.armLagSpeed).toBeCloseTo(12.5)
    // Raised to the camera's height, the camera at its socket: where it stood in the world.
    close(spring.transform.position, [0, 1.6, 0])
    close(level.actors.find(actor => actor.id === 'cam')?.transform.position, [0, 0, 0])
    // The start stands 4 m along +Z itself.
    close(worldOf(level, 'cam'), [0, 1.6, 4 + 4])
  })

  it('seats the camera through a turned arm camera, as it stands under it', () => {
    const start = { ...createActor('playerStart'), id: 'start' }
    const turned = { position: [0, 1, 0], rotation: [0, 180, 0], scale: [1, 1, 1] }
    const arm = { ...createActor('group'), id: 'arm', parentId: 'start', transform: turned }
    const camera = { ...createActor('camera'), id: 'cam', parentId: 'arm' }
    const level = written({ mode: 'thirdPerson', camera: { distance: 4, height: 1.6 } }, [
      start,
      // `as`: a transform read from a file, its triples as JSON holds them.
      arm as Actor,
      camera,
    ])
    // Four metres behind the start is four ahead of an arm turned about.
    close(level.actors.find(actor => actor.id === 'cam')?.transform.position, [0, 0.6, -4])
  })

  it('leaves the camera of a scene through the eyes where it was, its numbers never read', () => {
    const start = { ...createActor('playerStart'), id: 'start' }
    const camera = { ...createActor('camera'), id: 'cam', parentId: 'start' }
    const level = written({ mode: 'firstPerson', camera: { distance: 4, height: 1.6 } }, [
      start,
      camera,
    ])
    expect(level.settings.player.camera).toBeUndefined()
    expect(level.actors.find(actor => actor.id === 'cam')?.transform.position).toEqual(
      camera.transform.position,
    )
  })

  it('makes its arm camera and camera under a start that held none, tilted top down', () => {
    const start = { ...createActor('playerStart'), id: 'start' }
    const level = written({ mode: 'topDown', camera: { distance: 10, height: 1.7, pitch: -60 } }, [
      start,
    ])
    const camera = level.actors.find(actor => actor.kind === 'camera')
    expect(camera?.parentId).toBe('start-arm')
    expect(level.actors.find(actor => actor.id === 'start-arm')?.kind).toBe('armCamera')
    close(worldOf(level, camera?.id ?? ''), [0, 1.7 + 10 * Math.sin(Math.PI / 3), 10 * 0.5 + 4])
    // Play swings the arm about its origin, at the pivot the numbers said, and looks down the
    // arm at it: 10 m along a look 60° down, as the numbers played it.
    const pivot = inStartOf(level, 'start-arm')
    expect(pivot[1]).toBeCloseTo(1.7)
    const arm = armOfSeat('topDown', inStartOf(level, camera?.id ?? ''), pivot)
    expect(arm.armPitch).toBeCloseTo(-Math.PI / 3)
    expect(arm.armLength).toBeCloseTo(10)
  })

  it('swings the arm camera a start holds top down about the pivot the numbers said', () => {
    const start = { ...createActor('playerStart'), id: 'start' }
    const group = { ...createActor('group', { name: 'SpringArm' }), id: 'arm', parentId: 'start' }
    const camera = { ...createActor('camera'), id: 'cam', parentId: 'arm' }
    const level = written({ mode: 'topDown', camera: { distance: 11, height: 1.7, pitch: -69 } }, [
      start,
      group,
      camera,
    ])
    expect(level.actors.find(actor => actor.id === 'arm')?.kind).toBe('armCamera')
    // The camera where the numbers put it, and Play swinging the arm about its origin at the
    // pivot they said, looking down the arm 69° as they did — not from the camera's height.
    const seat = inStartOf(level, 'cam')
    close(seat, [0, 1.7 + 11 * Math.sin(69 * DEG), 11 * Math.cos(69 * DEG)])
    const pivot = inStartOf(level, 'arm')
    expect(pivot[1]).toBeCloseTo(1.7)
    const arm = armOfSeat('topDown', seat, pivot)
    expect(arm.armPitch).toBeCloseTo(-69 * DEG)
    expect(arm.armLength).toBeCloseTo(11)
  })

  // The arm's height is its parent's frame; the eye the numbers said is over the start's feet.
  it('swings at the eye an arm held through a raised body, and only the start’s own arm', () => {
    const start = { ...createActor('playerStart'), id: 'start' }
    const raised = { position: [0, 1, 0], rotation: [0, 0, 0], scale: [1, 1, 1] }
    const body = { ...createActor('group'), id: 'body', parentId: 'start', transform: raised }
    const group = { ...createActor('group', { name: 'SpringArm' }), id: 'arm', parentId: 'body' }
    const camera = { ...createActor('camera'), id: 'cam', parentId: 'arm' }
    // Another start's arm, its camera 2 m up: raised to its camera, as one looking level is.
    const other = { ...createActor('playerStart'), id: 'other' }
    const second = { ...group, id: 'arm2', parentId: 'other' }
    const lens = {
      ...createActor('camera'),
      id: 'cam2',
      parentId: 'arm2',
      transform: { position: [0, 2, 3], rotation: [0, 0, 0], scale: [1, 1, 1] },
    }
    const level = written({ mode: 'topDown', camera: { distance: 11, height: 1.7, pitch: -69 } }, [
      start,
      // `as`: a transform read from a file, its triples as JSON holds them.
      body as Actor,
      group,
      camera,
      other,
      second,
      // `as`: its transform's triples as JSON holds them, as the body's.
      lens as Actor,
    ])
    expect(inStartOf(level, 'arm')[1]).toBeCloseTo(1.7)
    close(inStartOf(level, 'cam'), [0, 1.7 + 11 * Math.sin(69 * DEG), 11 * Math.cos(69 * DEG)])
    expect(level.actors.find(actor => actor.id === 'arm2')?.transform.position[1]).toBeCloseTo(2)
  })

  it('leaves a vehicle’s chase camera its numbers', () => {
    const level = written({ mode: 'vehicle', avatar: 'Car', camera: { distance: 8, height: 2.4 } })
    expect(level.settings.player.camera).toEqual({ distance: 8, height: 2.4 })
  })

  it('reads a scene naming no mode in its project’s, else first person as a game mode says', () => {
    const start = { ...createActor('playerStart'), id: 'start' }
    const camera = { ...createActor('camera'), id: 'cam', parentId: 'start' }
    const numbers = { camera: { distance: 4, height: 1.6 } }
    const own = (level: Level) => level.actors.find(actor => actor.id === 'cam')?.transform.position
    // Its project plays through the eyes, or says nothing: the camera stays where it was put.
    const eyes = written(numbers, [start, camera], 'firstPerson')
    expect(own(eyes)).toEqual(camera.transform.position)
    expect(own(written(numbers, [start, camera]))).toEqual(camera.transform.position)
    // Its project plays in third person: the camera where the arm put it.
    close(own(written(numbers, [start, camera], 'thirdPerson')), [0, 1.6, 4])
  })

  it('says which of its arm’s settings no arm camera took: a camera right under its start', () => {
    const start = { ...createActor('playerStart'), id: 'start' }
    const camera = { ...createActor('camera'), id: 'cam', parentId: 'start' }
    const level = emptyLevel('Old')
    const player = { mode: 'thirdPerson', camera: { distance: 4, height: 1.6, lag: 0.1 } }
    const raw = { ...level, version: 2, actors: [start, camera], settings: { player } }
    expect(upgradedScene(raw).dropped).toEqual(['armLagSpeed'])
    // Under a SpringArm group, as files of then named it, its arm camera takes them.
    const arm = { ...createActor('group', { name: 'SpringArm' }), id: 'arm', parentId: 'start' }
    const held = { ...raw, actors: [start, arm, { ...camera, parentId: 'arm' }] }
    expect(upgradedScene(held).dropped).toEqual([])
  })
})

describe('a scene whose vehicle or aeroplane was the player’s', () => {
  /** A scene of version 3 driving `avatar`, as it was written then. */
  function third(player: Record<string, unknown>, avatar: Actor) {
    const level = emptyLevel('Old')
    const parsed = parseLevel({
      ...level,
      version: 3,
      actors: [avatar],
      settings: { ...level.settings, player },
    })
    if (!parsed.ok) throw new Error(parsed.error)
    return parsed.level
  }
  const car = (): Actor => ({
    ...createActor('mesh'),
    id: 'car',
    name: 'Car',
    transform: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [2, 3, 1] },
  })

  it('makes the avatar the engine’s car, its wheels on its scale, on the gearbox it drove', () => {
    const level = third(
      {
        mode: 'vehicle',
        avatar: 'Car',
        vehicle: {
          wheels: ['Wheel'],
          wheelRadius: 0.35,
          wheelWidth: 0.25,
          suspensionLength: 0.4,
          maxSteerAngle: 30,
          maxTorque: 500,
          drive: 'all',
        },
      },
      car(),
    )
    expect(level.settings.player).not.toHaveProperty('vehicle')
    const avatar = level.actors[0]
    const vehicle = avatar?.engine?.vehicle
    expect(vehicle).toMatchObject({
      kind: 'car',
      wheels: ['Wheel'],
      suspensionTravel: 0.4,
      maxTorque: 500,
      drive: 'all',
      gears: [2.66, 1.78, 1.3, 1, 0.74],
    })
    expect(vehicle?.wheelRadius).toBeCloseTo(0.35 * 3)
    expect(vehicle?.wheelWidth).toBeCloseTo(0.25 * 2)
    expect(vehicle?.maxSteerAngle).toBeCloseTo(Math.PI / 6)
    // The damping the game gave a driven body.
    expect(avatar?.engine?.physics).toEqual({ damping: { linear: 0.05, angular: 0.05 } })
  })

  it('makes the avatar of an aircraft scene an aeroplane, with the flight model it had or none', () => {
    const tuned = third({ mode: 'aircraft', avatar: 'Car', aircraft: { maxThrust: 9000 } }, car())
    const bare = third({ mode: 'aircraft', avatar: 'Car' }, car())
    expect(tuned.actors[0]).toMatchObject({ aircraft: { maxThrust: 9000 } })
    expect(bare.actors[0]).toMatchObject({ aircraft: {} })
    expect(tuned.settings.player).not.toHaveProperty('aircraft')
  })

  it('leaves a scene on foot as it was', () => {
    const level = third({ mode: 'thirdPerson' }, car())
    expect(level.actors[0]?.engine).toBeUndefined()
  })

  it('makes the avatar of a vehicle scene that gave no tuning the car it drove: ADS’s', () => {
    const vehicle = third({ mode: 'vehicle', avatar: 'Car' }, car()).actors[0]?.engine?.vehicle
    expect(vehicle).toMatchObject({ kind: 'car', wheels: [], maxTorque: 500, drive: 'all' })
    expect(vehicle?.wheelRadius).toBeCloseTo(0.35 * 3)
    expect(vehicle?.maxSteerAngle).toBeCloseTo(Math.PI / 6)
  })
})

describe('an avatar laid before its parts were actors', () => {
  const root = { ...createActor('group', { name: 'Hero' }), id: 'root' }
  const capsule = {
    ...createActor('group', { name: 'Capsule' }),
    id: 'capsule',
    parentId: 'root',
    transform: { position: [0, 0.9, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
  }
  const model = { ...createActor('model'), id: 'body', parentId: 'capsule' }
  const arm = { ...createActor('group', { name: 'SpringArm' }), id: 'arm', parentId: 'root' }
  const camera = {
    ...createActor('camera'),
    id: 'cam',
    parentId: 'arm',
    transform: { position: [0.5, 1.6, 4], rotation: [-10, 0, 0], scale: [1, 1, 1] },
  }

  it('makes its capsule and its arm camera actors, the game mode’s values on them', () => {
    const actors = partsOf([root, capsule, model, arm, camera], {
      capsuleHeight: 2,
      armLagSpeed: 10,
      walkSpeed: 5,
    })
    const level = { ...emptyLevel('Avatar'), version: 5, actors }
    const parsed = parseLevel(level)
    if (!parsed.ok) throw new Error(parsed.error)
    const kinds = parsed.level.actors.map(actor => actor.kind)
    expect(kinds).toEqual(['group', 'bodyCapsule', 'model', 'armCamera', 'camera'])
    const spring = parsed.level.actors[3]
    if (spring?.kind !== 'armCamera') throw new Error('no arm camera')
    // Its lag on, as a speed over 0 played it before the engine's `armLag`.
    expect(spring.character).toEqual({
      armLength: 4,
      armOffset: [0.5, 0, 0],
      armLag: true,
      armLagSpeed: 10,
    })
    const body = parsed.level.actors[1]
    expect(body?.kind === 'bodyCapsule' && body.character).toEqual({ capsuleHeight: 2 })
    // Every actor where it stood, the camera turned as it was.
    close(worldOf(parsed.level, 'cam'), [0.5, 1.6, 4])
    expect(parsed.level.actors[4]?.transform.rotation).toEqual([-10, 0, 0])
    close(worldOf(parsed.level, 'body'), [0, 0.9, 0])
  })

  it('leaves a group of another name, or a Capsule holding no model, a group', () => {
    const bare = { ...capsule, id: 'bare' }
    const kinds = partsOf([root, bare, { ...arm, name: 'Boom' }, camera], {}).map(actor =>
      typeof actor === 'object' && actor !== null && 'kind' in actor ? actor.kind : null,
    )
    expect(kinds).toEqual(['group', 'group', 'group', 'camera'])
  })

  it('makes parts of what a scene’s Player Start holds only: a prop named Capsule stays a group', () => {
    const start = { ...createActor('playerStart'), id: 'start' }
    const held = { ...capsule, parentId: 'start' }
    const prop = { ...capsule, id: 'prop', parentId: null }
    const crate = { ...model, id: 'crate', parentId: 'prop' }
    const level = { ...emptyLevel('Old'), version: 4, actors: [start, held, model, prop, crate] }
    const parsed = parseLevel(level)
    if (!parsed.ok) throw new Error(parsed.error)
    expect(parsed.level.actors.map(actor => actor.kind)).toEqual([
      'playerStart',
      'bodyCapsule',
      'model',
      'group',
      'model',
    ])
  })
})

describe('an arm camera written before the engine had its lag and tilt switches', () => {
  const arm = (id: string, extra: Record<string, unknown>) => ({
    ...createActor('armCamera'),
    id,
    ...extra,
  })

  // A lag was on at any speed over 0; the engine's lag is off until `armLag` turns it on.
  it('keeps its lag on where it lagged, and its tilt as the engine’s field', () => {
    const level = emptyLevel('Arms')
    const raw = {
      ...level,
      version: 5,
      actors: [
        arm('lags', { character: { armLagSpeed: 12.5 }, inheritPitch: false }),
        arm('still', { character: { armLagSpeed: 0, armLength: 3 } }),
        arm('bare', { character: undefined }),
      ],
    }
    const parsed = parseLevel(upgradedScene(raw).level)
    if (!parsed.ok) throw new Error(parsed.error)
    const [lags, still, bare] = parsed.level.actors
    expect(parsed.level.version).toBe(6)
    expect(lags).toHaveProperty('character', {
      armLag: true,
      armLagSpeed: 12.5,
      armInheritPitch: false,
    })
    expect(lags).not.toHaveProperty('inheritPitch')
    expect(still).toHaveProperty('character', { armLength: 3, armLag: false })
    expect(bare).not.toHaveProperty('character')
  })

  // Written by this version, a lag left off at a speed stays off.
  it('leaves a scene of this version as it is', () => {
    const level = emptyLevel('Arms')
    const off = arm('off', { character: { armLagSpeed: 5 } })
    const parsed = parseLevel(upgradedScene({ ...level, actors: [off] }).level)
    if (!parsed.ok) throw new Error(parsed.error)
    expect(parsed.level.actors[0]).toHaveProperty('character', { armLagSpeed: 5 })
  })
})

describe('engine values saved under a field the engine renamed', () => {
  const saved = {
    contactShadowBendMaxLights: 4,
    contactShadowBendSurfaceThickness: 0.2,
    bloomIntensity: 0.6,
  }
  const renamed = {
    contactShadowMaxLights: 4,
    contactShadowSurfaceThickness: 0.2,
    bloomIntensity: 0.6,
  }

  // Renamed as the file is read (`readDocument`), once: the schema reads what it is handed.
  async function readScene(raw: unknown): Promise<Level> {
    const path = 'Scenes/Shadows.scene.json'
    const parsed = parseLevel(
      await readDocument(memoryFileSystem({ [path]: JSON.stringify(raw) }), path),
    )
    if (!parsed.ok) throw new Error(parsed.error)
    return parsed.level
  }

  it('reads a scene’s under the new names, the others as they were', async () => {
    const level = emptyLevel('Shadows')
    const raw = { ...level, settings: { ...level.settings, engine: { values: saved } } }
    expect((await readScene(raw)).settings.engine?.values).toEqual(renamed)
  })

  // The project's file is read so (`readDocument`), as the exported game reads its manifest.
  it('reads a project’s so too, a value saved under the new name winning', async () => {
    const manifest = {
      format: 't3d-project',
      version: 1,
      id: 'p',
      name: 'Shadows',
      description: '',
      startLevel: 'Levels/Main.level.json',
      created: 0,
      template: 'blank',
      engine: { values: { ...saved, contactShadowMaxLights: 2 } },
    }
    const fs = memoryFileSystem({ [PROJECT_FILE]: JSON.stringify(manifest) })
    expect(Project.parse(await readDocument(fs, PROJECT_FILE)).engine?.values).toEqual({
      ...renamed,
      contactShadowMaxLights: 2,
    })
  })

  it('keeps a field named as an object’s own members are, as it was saved', async () => {
    const level = emptyLevel('Shadows')
    const values = { constructor: 3, toString: 'x', contactShadowBendMaxLights: 4 }
    const raw = { ...level, settings: { ...level.settings, engine: { values } } }
    expect((await readScene(raw)).settings.engine?.values).toEqual({
      constructor: 3,
      toString: 'x',
      contactShadowMaxLights: 4,
    })
  })
})

describe('a camera patched under a lens field’s name of before its film camera', () => {
  const lens = createActor('camera', { name: 'Lens' })

  // Only a focus the older fields gave took the 10 m it had; the engine's own focuses at 1000 m.
  it('keeps the focus its film camera has, its distance the engine’s', () => {
    const focusing = patchedActor(lens, { cine: { focusMethod: 'manual' } })
    expect(focusing).not.toHaveProperty('cine.focusDistance')

    const patched = patchedActor(focusing, { aperture: 2.8 })

    expect(patched).toMatchObject({ cine: { focusMethod: 'manual', aperture: 2.8 } })
    expect(patched).not.toHaveProperty('cine.focusDistance')
    expect(patchedActor(lens, { focusMethod: 'manual' })).toHaveProperty('cine.focusDistance', 10)
  })
})
