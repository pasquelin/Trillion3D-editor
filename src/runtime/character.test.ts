import { describe, expect, it, vi } from 'vitest'
import type { World } from 'trillion3d'
import type { Actor, Vec3 } from '@/model/level'
import { Project } from '@/model/project'
import { testEngine } from '@/testing/engine-fixtures'
import {
  armOfSeat,
  beforeTheEyes,
  createPlayerRig,
  headingOf,
  seatedEye,
  type RigControls,
} from './character'
import { createActor, emptyLevel } from '@/model/factory'
import { worldTransformOf } from '@/model/playerGround'
import { playedLevel } from './gameSettings'
import { createIntents } from './intents'
import { pedalsOf } from './machines'
import { avatarRig } from './avatarRig'
import type { Car } from './vehicle'

const close = (actual: Vec3, expected: Vec3) =>
  expected.forEach((value, axis) => expect(actual[axis]).toBeCloseTo(value, 6))

describe('the camera through the eyes', () => {
  it('stands where its camera actor sits on the body: before the face, at its height', () => {
    // Seated 30 cm before the eye's axis and at 1.52 m, the engine's eye being at 1.7 m.
    close(seatedEye([2, 1.7, 5], 0, [0.1, 1.52, -0.3], 1.7), [2.1, 1.52, 4.7])
  })

  it('turns with the body’s yaw alone, so it stays before the face whichever way it looks', () => {
    // Facing −X (a quarter turn left), ahead is −X and the right is −Z.
    close(seatedEye([0, 1.7, 0], Math.PI / 2, [0.1, 1.52, -0.3], 1.7), [-0.3, 1.52, -0.1])
  })

  it('hangs from the head a camera before the face, never one standing back on a boom', () => {
    // The template's eyes: 30 cm before the eye's axis, at the eye's height.
    expect(beforeTheEyes([0, 1.52, -0.3], 1.52)).toBe(true)
    // A camera 4 m behind and above: the head's least turn would swing it the boom's length.
    expect(beforeTheEyes([0, 1.6, 4], 1.52)).toBe(false)
  })
})

describe('a camera at the end of an arm camera, in play', () => {
  /** An avatar at the origin: its arm `armAt` up, turned by `turn` (degrees), `length` long, its
   *  camera `camera` off the socket. */
  function seatOf(armAt: Vec3, length: number, camera: Vec3, turn: Vec3 = [0, 0, 0]): Vec3 {
    const arm: Actor = {
      ...createActor('group'),
      kind: 'armCamera',
      id: 'arm',
      transform: { position: armAt, rotation: turn, scale: [1, 1, 1] },
      character: { armLength: length },
    }
    const lens: Actor = {
      ...createActor('camera'),
      id: 'cam',
      parentId: 'arm',
      transform: { position: camera, rotation: [0, 0, 0], scale: [1, 1, 1] },
    }
    // The seat is where the camera stands in the avatar's frame, as the rig reads it off the view.
    return worldTransformOf({ ...emptyLevel('Avatar'), actors: [arm, lens] }, lens).position
  }

  it('swings about the arm’s own origin, where the engine hangs it (`armPivot`)', () => {
    const pivot: Vec3 = [0, 2.6, 0]
    // 4 m long, its camera 0.3 m aside and 0.5 m further back than its socket: kept at the end.
    const arm = armOfSeat('thirdPerson', seatOf(pivot, 4, [0.3, 0, 0.5]), pivot)
    expect(arm.armLength).toBeCloseTo(4.5, 6)
    close(arm.armOffset, [0.3, 0, 0])
  })

  it('hangs an arm off the body’s axis at its own origin, its end’s offset left alone', () => {
    const pivot: Vec3 = [0.5, 2, -1]
    const arm = armOfSeat('thirdPerson', seatOf(pivot, 4, [0, 0, 0]), pivot)
    expect(arm.armLength).toBeCloseTo(4, 6)
    close(arm.armOffset, [0, 0, 0])
  })

  it('holds an arm that does not tilt with the look at the tilt it is turned by', () => {
    // Top down, or `armInheritPitch: false`: 1.7 m up, turned 30° down, 8 m long.
    const pivot: Vec3 = [0, 1.7, 0]
    const arm = armOfSeat('topDown', seatOf(pivot, 8, [0, 0, 0], [-30, 0, 0]), pivot)
    expect(arm.armPitch).toBeCloseTo(-Math.PI / 6, 6)
    expect(arm.armLength).toBeCloseTo(8, 6)
    close(arm.armOffset, [0, 0, 0])
  })
})

describe('an avatar a sequence has moved', () => {
  const PROJECT = Project.parse({
    format: 't3d-project',
    version: 1,
    id: 'avatars',
    name: 'Avatars',
    description: '',
    startLevel: 'Scenes/Main.scene.json',
    created: 1,
    template: 'blank',
  })
  /** The control map at rest — or walking ahead —, and no script asking anything. */
  const controlsOf = (car: Car | null = null, ahead = 0): RigControls => ({
    // `as`: the members of the control map a rig reads.
    input: {
      actions: { axis: () => 0, axis2: () => ({ x: 0, y: -ahead }), button: () => false },
    } as unknown as RigControls['input'],
    intents: createIntents(),
    warn: () => {},
    info: () => {},
    vehicles: { of: () => car },
  })

  /**
   * A character seen from behind, its Player Start at (1, 0, 2), the control map walking ahead, on
   * the engine's controller as a rig meets it: a camera the game moved takes the body's eye there
   * at the next update, which stands the camera on its arm, behind the eye.
   */
  function seenFromBehind() {
    const start: Actor = {
      ...createActor('playerStart'),
      transform: { position: [1, 0, 2], rotation: [0, 0, 0], scale: [1, 1, 1] },
    }
    const marker = testEngine.object.group()
    marker.position.set(1, 0, 2)
    const camera = testEngine.camera.perspective()
    /** Where the controller put the camera last: anywhere else, the game moved it. */
    const written = { x: Number.NaN, y: Number.NaN, z: Number.NaN }
    const feet = { x: 1, y: 0, z: 2 }
    const controls = {
      kind: 'orbit',
      eyeHeight: 1.6,
      capsuleHeight: 1.8,
      armLength: 0,
      armOffset: [0, 0, 0],
      armPitch: null,
      armPivot: null,
      autoUpdate: true,
      feet,
      velocity: { x: 0, y: 0, z: 0 },
      onGround: true,
      // `as`: what the rig hands the body in place of the keys, read back by the tests.
      input: null as { forward?: number } | null,
      onJump: null,
      update: () => {
        const { x, y, z } = camera.position
        if (x !== written.x || y !== written.y || z !== written.z)
          Object.assign(feet, { x, y: y - controls.eyeHeight, z })
        camera.position.set(feet.x, feet.y + controls.eyeHeight, feet.z + controls.armLength)
        Object.assign(written, { x: camera.position.x, y: camera.position.y, z: camera.position.z })
      },
    }
    // `as`: the camera and the controller's members a character rig reads and writes.
    const world = { camera, controls } as unknown as World
    const played = playedLevel(PROJECT, { ...emptyLevel('Field'), actors: [start] })
    const level = {
      ...played,
      settings: { ...played.settings, player: { ...played.settings.player, mode: 'thirdPerson' } },
    } satisfies typeof played
    const rig = createPlayerRig(testEngine, world, level, () => marker, controlsOf(null, 1))
    /** A frame of play: the engine steps its controller, then the game's step comes. */
    const frame = () => {
      controls.update()
      rig.step(1 / 60)
    }
    return { marker, camera, controls, rig, frame }
  }

  it('takes the character along where a sequence walks its Player Start, its camera following', () => {
    const { marker, camera, controls, rig, frame } = seenFromBehind()
    // Seen from behind: the camera on an arm, never at the eye.
    expect(controls.armLength).toBeGreaterThan(0)
    frame()
    rig.hold?.(true)
    // The sequence walks the avatar along x, frame after frame.
    for (const x of [2, 3, 4]) {
      marker.position.set(x, 0, 2)
      frame()
      // The hero stands where the sequence put him, the body with him, the camera 4 m behind.
      expect(marker.position.x).toBe(x)
      expect(controls.feet.x).toBeCloseTo(x, 6)
      expect(camera.position.x).toBeCloseTo(x, 6)
      expect(camera.position.z).toBeCloseTo(2 + controls.armLength, 6)
      // The control map walks ahead: nothing walks the body the sequence holds.
      expect(controls.input?.forward).toBe(0)
    }
    rig.dispose()
  })

  it('leaves the character where a paused sequence holds him, then lets him go from there', () => {
    const { marker, camera, controls, rig, frame } = seenFromBehind()
    frame()
    rig.hold?.(true)
    marker.position.set(5, 0, 3)
    marker.rotation.set(0, Math.PI / 2, 0)
    frame()
    // Paused, the sequence writes nothing: frame after frame, the hero stays where it left him.
    frame()
    frame()
    expect(marker.position.x).toBe(5)
    expect(marker.position.z).toBe(3)
    // It ends: nothing left to jump — the body is there, facing its way, the look the player's.
    rig.hold?.(false)
    frame()
    frame()
    expect(controls.feet).toMatchObject({ x: 5, z: 3 })
    expect(marker.position.x).toBeCloseTo(5, 6)
    expect(marker.position.z).toBeCloseTo(3, 6)
    expect(marker.rotation.y).toBeCloseTo(Math.PI / 2, 6)
    expect(camera.rotation.y).toBeCloseTo(0, 6)
    // The player's own again: the control map walks it.
    expect(controls.input?.forward).toBe(1)
    rig.dispose()
  })

  it('holds a driven vehicle still while a sequence moves it, its pedals let go', () => {
    const made = createActor('mesh', { name: 'Car', shape: 'box' })
    if (made.kind !== 'mesh') throw new Error('a mesh actor')
    const actor: Actor = { ...made, physics: 'dynamic' }
    const body = testEngine.object.mesh(
      testEngine.geometry.box(1, 1, 1),
      testEngine.material.meshBasic({}),
    )
    body.physics = 'dynamic'
    const physics = body.physics
    if (!physics) throw new Error('a body of the physics')
    const drive = vi.fn()
    // `as`: the camera and the scene a chase arm reads, the controller let go.
    const world = {
      camera: testEngine.camera.perspective(),
      controls: { kind: 'orbit' },
    } as unknown as World
    const played = playedLevel(PROJECT, { ...emptyLevel('Road'), actors: [actor] })
    const level = {
      ...played,
      settings: { ...played.settings, player: { ...played.settings.player, mode: 'vehicle' } },
    } satisfies typeof played
    const rig = avatarRig(
      testEngine,
      world,
      level,
      { actor, body },
      controlsOf({ drive, tune: () => {}, wheels: () => [], dispose: () => {} }),
    )
    if (!rig) throw new Error('a vehicle rig')
    physics.velocity.set(0, -9, 0)
    rig.hold?.(true)
    expect(drive).toHaveBeenLastCalledWith(pedalsOf(0, 0, false))
    expect(physics.velocity.y).toBe(0)
    // A frame of gravity: the body stays where the sequence puts it, the control map drives nothing.
    physics.velocity.set(0, -0.2, 0)
    drive.mockClear()
    rig.step(1 / 60)
    expect(physics.velocity.y).toBe(0)
    expect(drive).not.toHaveBeenCalled()
    // Taken below the fall height, it stays where the sequence puts it: no start takes it back.
    body.position.set(0, level.settings.killZ - 5, 0)
    rig.step(1 / 60)
    expect(body.position.y).toBe(level.settings.killZ - 5)
    rig.hold?.(false)
    rig.step(1 / 60)
    expect(drive).toHaveBeenCalled()
  })
})

describe('a character while a sequence’s cut camera is on air', () => {
  const PROJECT = Project.parse({
    format: 't3d-project',
    version: 1,
    id: 'cuts',
    name: 'Cuts',
    description: '',
    startLevel: 'Scenes/Main.scene.json',
    created: 1,
    template: 'blank',
  })
  /** Where the cut camera's actor stands: far off the hero, up in the air. */
  const SHOT: Vec3 = [20, 6, -15]
  const STEP = 1 / 60

  /**
   * A character from its Player Start at (1, 0, 2), on the engine's controller as the engine runs
   * it (`characterUpdate.ts`): it steps the camera the world shows, a camera put on air taking
   * the pose it wrote last (`followCharacter`); a camera moved off where it wrote it is a host's
   * move of the body's eye; it walks the body 1 m/s as it is handed, then stands the camera on its
   * arm. The control map walks ahead (`walking`, the controls unlocked) or is at rest (locked).
   * `seated`: seen through the eyes, from a camera actor before them, which the rig steps itself.
   */
  function onTheEngine({ walking = false, seated = false } = {}) {
    const start: Actor = {
      ...createActor('playerStart'),
      transform: { position: [1, 0, 2], rotation: [0, 0, 0], scale: [1, 1, 1] },
    }
    const eyes: Actor = {
      ...createActor('camera'),
      parentId: start.id,
      transform: { position: [0, 1.6, -0.1], rotation: [0, 0, 0], scale: [1, 1, 1] },
    }
    const marker = testEngine.object.group()
    marker.position.set(1, 0, 2)
    const seat = testEngine.object.group()
    seat.position.set(0, 1.6, -0.1)
    marker.add(seat)
    const game = testEngine.camera.perspective()
    const shot = testEngine.camera.perspective()
    let onAir = game
    const written = { x: Number.NaN, y: Number.NaN, z: Number.NaN }
    const feet = { x: 1, y: 0, z: 2 }
    const controls = {
      kind: 'orbit',
      eyeHeight: 1.6,
      capsuleHeight: 1.8,
      armLength: 0,
      armOffset: [0, 0, 0],
      armPitch: null,
      armPivot: null,
      autoUpdate: true,
      feet,
      velocity: { x: 0, y: 0, z: 0 },
      onGround: true,
      // `as`: what the rig hands the body in place of the keys.
      input: null as { forward?: number } | null,
      onJump: null,
      update: (dt = 0) => {
        const { x, y, z } = onAir.position
        if (x !== written.x || y !== written.y || z !== written.z)
          Object.assign(feet, { x, y: y - controls.eyeHeight, z })
        feet.z -= (controls.input?.forward ?? 0) * dt
        onAir.position.set(feet.x, feet.y + controls.eyeHeight, feet.z + controls.armLength)
        Object.assign(written, { x: onAir.position.x, y: onAir.position.y, z: onAir.position.z })
      },
    }
    const world = {
      get camera() {
        return onAir
      },
      set camera(next) {
        onAir = next
        if (!Number.isNaN(written.x)) next.position.set(written.x, written.y, written.z)
      },
      controls,
    }
    const played = playedLevel(PROJECT, {
      ...emptyLevel('Field'),
      actors: seated ? [start, eyes] : [start],
    })
    const mode = seated ? 'firstPerson' : 'thirdPerson'
    const level = {
      ...played,
      settings: { ...played.settings, player: { ...played.settings.player, mode } },
    } satisfies typeof played
    const rig = createPlayerRig(
      testEngine,
      // `as`: the camera and the controller's members a character rig reads and writes.
      world as unknown as World,
      level,
      id => (id === eyes.id ? seat : marker),
      controlsOf(walking),
    )
    /** A camera put on air, as a sequence's cut track does through the session's view. */
    const lend = (camera: typeof game) => {
      world.camera = camera
      rig.viewed?.()
    }
    /**
     * A frame: the engine steps its controller unless told not to, the game steps, then a playing
     * sequence stands its cut camera where its actor is (`createCutCameras.follow`).
     */
    const frame = (playing = true) => {
      if (controls.autoUpdate) controls.update(STEP)
      rig.move?.(STEP)
      rig.step(STEP)
      if (playing && onAir === shot) shot.position.set(...SHOT)
    }
    const at = (): Vec3 => [feet.x, feet.y, feet.z]
    return { marker, game, shot, controls, rig, lend, frame, at }
  }

  /** The control map at rest — the controls locked — or walking ahead. */
  const controlsOf = (walking: boolean): RigControls => ({
    // `as`: the members of the control map a rig reads.
    input: {
      actions: {
        axis: () => 0,
        axis2: () => ({ x: 0, y: walking ? -1 : 0 }),
        button: () => false,
      },
    } as unknown as RigControls['input'],
    intents: createIntents(),
    warn: () => {},
    info: () => {},
    vehicles: { of: () => null },
  })

  const far = (point: Vec3) => Math.hypot(point[0] - SHOT[0], point[2] - SHOT[2]) > 10

  it.each([
    ['locked', false],
    ['free', true],
  ])(
    'leaves the body where it stood, controls %s, never at the cut camera, and goes on from there',
    (_controls, walking) => {
      const { game, shot, rig, lend, frame, at } = onTheEngine({ walking })
      frame()
      frame()
      const before = at()
      const pose = game.position.clone()
      lend(shot)
      for (let i = 0; i < 10; i++) {
        frame()
        // The cut camera stands at its actor; the hero is not taken there.
        expect(far(at())).toBe(true)
        expect(rig.feet()).toEqual(before)
      }
      lend(game)
      // The game's camera comes back where the controller left it: nothing jumps.
      expect(game.position.toArray()).toEqual(pose.toArray())
      frame()
      expect(at()[0]).toBe(before[0])
      // Walking, the player goes on from where he stood; at rest, he stays.
      if (walking) expect(at()[2]).toBeLessThan(before[2])
      else expect(at()).toEqual(before)
      rig.dispose()
    },
  )

  it('takes the body where a Player binding puts the avatar, never to the cut camera', () => {
    const { marker, shot, game, controls, rig, lend, frame, at } = onTheEngine()
    frame()
    lend(shot)
    rig.hold?.(true)
    for (const x of [3, 4, 5]) {
      marker.position.set(x, 0, 3)
      frame()
      expect(far(at())).toBe(true)
      // Where the game reads the avatar — its triggers, its scripts —: the sequence's.
      expect(rig.feet()).toEqual([x, 0, 3])
    }
    lend(game)
    frame()
    rig.hold?.(false)
    frame()
    frame()
    // Let go, the body is where the sequence left the avatar, the camera on its arm behind it.
    expect(at()).toEqual([5, 0, 3])
    expect(game.position.z).toBeCloseTo(3 + controls.armLength, 6)
    rig.dispose()
  })

  it('leaves a final shot held at its end to the sequence: the controller takes it not over', () => {
    const { shot, game, rig, lend, frame, at } = onTheEngine({ walking: true })
    frame()
    const before = at()
    lend(shot)
    frame()
    // Held on its last frame, the sequence no longer writes; the player's controls are back.
    for (let i = 0; i < 10; i++) frame(false)
    expect(shot.position.toArray()).toEqual(SHOT)
    expect(at()).toEqual(before)
    // Stopped by a script: the game's camera back, the player walks on from where he stood.
    lend(game)
    frame()
    expect(at()[2]).toBeLessThan(before[2])
    rig.dispose()
  })

  it('reads the body at rest to its animation while a cut freezes it, walking again once back', () => {
    const { marker, shot, game, controls, rig, lend } = onTheEngine({ walking: true })
    // Caught mid-stride in the air: the controller keeps that velocity and footing, frozen.
    Object.assign(controls.velocity, { x: 0, y: 2, z: -3 })
    controls.onGround = false
    expect(rig.readingOf(marker)).toMatchObject({ speed: 3, grounded: false })
    lend(shot)
    expect(rig.readingOf(marker)).toMatchObject({
      speed: 0,
      forward: 0,
      strafe: 0,
      verticalSpeed: 0,
      grounded: true,
      jumped: false,
    })
    lend(game)
    expect(rig.readingOf(marker)).toMatchObject({ speed: 3, verticalSpeed: 2, grounded: false })
    rig.dispose()
  })

  // The first shot's ease in from the player's camera: a blend camera on air, posed between the
  // two each frame. Under it, the player walks on and his camera follows him, as it would on air.
  it.each([
    ['behind', false],
    ['through the eyes', true],
  ])(
    'walks on, seen from %s, under a blend that reads the game’s camera, nothing jumping',
    (_seen, seated) => {
      const { game, shot, controls, rig, lend, frame, at } = onTheEngine({ walking: true, seated })
      frame()
      const before = at()
      const blend = testEngine.camera.perspective()
      lend(blend)
      rig.underBlend?.(game)
      for (let i = 0; i < 5; i++) {
        frame()
        // The view's blend poses its camera between the two, somewhere the body never goes.
        blend.position.set(...SHOT)
      }
      // He walked on, his camera with him, the blend's left where the blend posed it.
      expect(at()[2]).toBeLessThan(before[2])
      expect(far(at())).toBe(true)
      expect(game.position.z).toBeCloseTo(at()[2] + (seated ? -0.1 : controls.armLength), 6)
      expect(blend.position.toArray()).toEqual(SHOT)
      expect(controls.autoUpdate).toBe(false)
      // The shot alone: he stands where he was.
      lend(shot)
      rig.underBlend?.(null)
      const stood = at()
      for (let i = 0; i < 3; i++) frame()
      expect(at()).toEqual(stood)
      rig.dispose()
    },
  )

  it('steps no camera seated through the eyes while a cut is on air', () => {
    const { shot, game, controls, rig, lend, frame, at } = onTheEngine({
      walking: true,
      seated: true,
    })
    // Seated, the rig steps the controller itself (`move`).
    expect(controls.autoUpdate).toBe(false)
    frame()
    const before = at()
    lend(shot)
    for (let i = 0; i < 5; i++) frame()
    expect(at()).toEqual(before)
    lend(game)
    frame()
    expect(at()[2]).toBeLessThan(before[2])
    expect(far(at())).toBe(true)
    rig.dispose()
  })
})

describe('a scene seen around, while a sequence’s cut camera is on air', () => {
  // Given the cut camera, the engine's orbit controller turned it about its target each frame.
  it('steps no orbit while a cut is on air, and orbits the game’s camera again once it is back', () => {
    const game = testEngine.camera.perspective()
    const shot = testEngine.camera.perspective()
    const world = {
      camera: game,
      controls: {
        kind: 'none',
        autoUpdate: false,
        target: testEngine.math.vector3(),
        update: () => {},
      },
    }
    const project = Project.parse({
      format: 't3d-project',
      version: 1,
      id: 'orbit',
      name: 'Orbit',
      description: '',
      startLevel: 'Scenes/Main.scene.json',
      created: 1,
      template: 'blank',
    })
    const rig = createPlayerRig(
      testEngine,
      // `as`: the camera and the controller's members an orbit reads and writes.
      world as unknown as World,
      playedLevel(project, emptyLevel('Field')),
      () => null,
      {
        // `as`: the members of the control map an orbit never reads.
        input: {} as RigControls['input'],
        intents: createIntents(),
        warn: () => {},
        info: () => {},
        vehicles: { of: () => null },
      },
    )
    expect(world.controls).toMatchObject({ kind: 'orbit', autoUpdate: true })
    world.camera = shot
    rig.viewed?.()
    expect(world.controls.autoUpdate).toBe(false)
    world.camera = game
    rig.viewed?.()
    expect(world.controls.autoUpdate).toBe(true)
    rig.dispose()
  })

  // Handed the game's camera for the time of a step, the engine made its orbit again, canvas
  // listeners and all, twice a frame for the whole blend, and lost a drag in progress.
  it('leaves the orbit at rest under a blend that reads the game’s camera, the blend on air', () => {
    const game = testEngine.camera.perspective()
    const blend = testEngine.camera.perspective()
    /** The camera on air each time the controller stepped. */
    const stepped: unknown[] = []
    /** The cameras put on air, which the engine makes its orbit again on. */
    const lent: unknown[] = []
    let onAir = game
    const world = {
      get camera() {
        return onAir
      },
      set camera(next) {
        lent.push(next)
        onAir = next
      },
      controls: {
        kind: 'none',
        autoUpdate: false,
        target: testEngine.math.vector3(),
        update: () => void stepped.push(world.camera),
      },
    }
    const project = Project.parse({
      format: 't3d-project',
      version: 1,
      id: 'orbit',
      name: 'Orbit',
      description: '',
      startLevel: 'Scenes/Main.scene.json',
      created: 1,
      template: 'blank',
    })
    const rig = createPlayerRig(
      testEngine,
      // `as`: the camera and the controller's members an orbit reads and writes.
      world as unknown as World,
      playedLevel(project, emptyLevel('Field')),
      () => null,
      {
        // `as`: the members of the control map an orbit never reads.
        input: {} as RigControls['input'],
        intents: createIntents(),
        warn: () => {},
        info: () => {},
        vehicles: { of: () => null },
      },
    )
    stepped.length = 0
    world.camera = blend
    rig.viewed?.()
    lent.length = 0
    rig.underBlend?.(game)
    rig.move?.(1 / 60)
    expect(stepped).toEqual([])
    expect(lent).toEqual([])
    expect(world.camera).toBe(blend)
    expect(world.controls.autoUpdate).toBe(false)
    // Back on air, it orbits again.
    world.camera = game
    rig.viewed?.()
    expect(world.controls.autoUpdate).toBe(true)
    rig.dispose()
  })
})

describe("the game's camera, a camera actor's", () => {
  // Lent before the avatar was refused, the lens was made twice, its refusals said twice.
  it('takes the shot’s lens once where the avatar cannot be driven, by the rig that plays', () => {
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const made = createActor('mesh', { name: 'Car', shape: 'box' })
    const shot = {
      ...createActor('camera', { name: 'Shot' }),
      cine: { focalLength: 85, noSuchLensField: 1 },
    }
    const body = testEngine.object.mesh(
      testEngine.geometry.box(1, 1, 1),
      testEngine.material.meshBasic({}),
    )
    /** The cameras put on air. */
    const lent: unknown[] = []
    let onAir = testEngine.camera.perspective()
    const world = {
      get camera() {
        return onAir
      },
      set camera(next) {
        lent.push(next)
        onAir = next
      },
      controls: { kind: 'orbit', autoUpdate: true },
    }
    const project = Project.parse({
      format: 't3d-project',
      version: 1,
      id: 'parked',
      name: 'Parked',
      description: '',
      startLevel: 'Scenes/Main.scene.json',
      created: 1,
      template: 'blank',
    })
    const played = playedLevel(project, { ...emptyLevel('Road'), actors: [made, shot] })
    const level = {
      ...played,
      settings: {
        ...played.settings,
        player: { ...played.settings.player, mode: 'vehicle', avatar: 'Car' },
      },
    } satisfies typeof played
    const rig = createPlayerRig(
      testEngine,
      // `as`: the camera and the controller's members a camera rig reads and writes.
      world as unknown as World,
      level,
      id => (id === made.id ? body : id === shot.id ? testEngine.object.group() : null),
      {
        // `as`: the members of the control map a camera rig never reads.
        input: {} as RigControls['input'],
        intents: createIntents(),
        warn: () => {},
        info: () => {},
        vehicles: { of: () => null },
      },
    )

    expect(lent).toHaveLength(1)
    expect(lent[0]).toMatchObject({ isFilmCamera: true, focalLength: 85 })
    expect(
      warned.mock.calls.filter(([text]) => String(text).includes('noSuchLensField')),
    ).toHaveLength(1)
    rig.dispose()
    warned.mockRestore()
  })

  /** A world whose camera a camera rig poses, and the rig made for `actors`. */
  function played(actors: Actor[]) {
    const own = testEngine.camera.perspective()
    const world = { camera: own, controls: { kind: 'orbit', autoUpdate: true } }
    const project = Project.parse({
      format: 't3d-project',
      version: 1,
      id: 'shot',
      name: 'Shot',
      description: '',
      startLevel: 'Scenes/Main.scene.json',
      created: 1,
      template: 'blank',
    })
    const nodes = new Map(actors.map(actor => [actor.id, testEngine.object.group()]))
    const rig = createPlayerRig(
      testEngine,
      // `as`: the camera and the controller's members a camera rig reads and writes.
      world as unknown as World,
      playedLevel(project, { ...emptyLevel('Field'), actors }),
      id => nodes.get(id) ?? null,
      {
        // `as`: the members of the control map a camera rig never reads.
        input: {} as RigControls['input'],
        intents: createIntents(),
        warn: () => {},
        info: () => {},
        vehicles: { of: () => null },
      },
    )
    return { own, world, rig }
  }

  it('is the engine’s film camera of a camera whose lens is named, framed by its lens', () => {
    const shot = { ...createActor('camera', { name: 'Shot' }), fov: 90, cine: { focalLength: 85 } }
    const { own, world, rig } = played([shot])

    expect(world.camera).not.toBe(own)
    expect(world.camera).toMatchObject({ isFilmCamera: true, focalLength: 85 })
    // The lens's field, its fov aside.
    expect(world.camera.fov).toBeCloseTo((2 * Math.atan(13.365 / 170) * 180) / Math.PI, 6)
    rig.dispose()
  })

  it('stays the world’s own, the actor’s optics written on it, for a camera without a lens', () => {
    const shot = { ...createActor('camera', { name: 'Shot' }), fov: 70 }
    const { own, world, rig } = played([shot])

    expect(world.camera).toBe(own)
    expect(world.camera.fov).toBe(70)
    rig.dispose()
  })
})

describe('the way a body seen from outside turns to', () => {
  it('faces the way it is asked to walk, turned by the head', () => {
    expect(headingOf({ forward: 1 }, 0, 1)).toBeCloseTo(0)
    expect(headingOf({ forward: 1 }, Math.PI / 2, 0)).toBeCloseTo(Math.PI / 2)
    expect(headingOf({ right: 1 }, 0, 0)).toBeCloseTo(-Math.PI / 2)
    expect(Math.abs(headingOf({ wishZ: 1 }, 0, 0))).toBeCloseTo(Math.PI)
  })

  it('never turns by the way it goes: asked nothing — slid, carried, pushed —, it keeps its way', () => {
    expect(headingOf({}, 0, 0.7)).toBe(0.7)
    expect(headingOf({ forward: 0.01 }, 0, 0.7)).toBe(0.7)
  })
})
