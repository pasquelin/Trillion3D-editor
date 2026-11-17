import { describe, expect, it } from 'vitest'
import { createActor, emptyLevel } from '@/model/factory'
import type { Level, Vec3 } from '@/model/level'
import { armSegments, capsuleCage, rigAidsOf, rigAidsSelected, type Placed } from './rigAids'

const DEFAULTS = { capsuleHeight: 1.76, capsuleRadius: 0.34, eyeHeight: 1.52 }
const LEVEL_TURN = { x: 0, y: 0, z: 0, w: 1 }

function levelWith(player: Partial<Level['settings']['player']>, at: Vec3 = [0, 0, 10]) {
  const start = createActor('playerStart')
  const level = emptyLevel('Main')
  const placed: Placed = {
    positionOf: id => (id === start.id ? at : null),
    turnOf: id => (id === start.id ? LEVEL_TURN : null),
  }
  return {
    level: {
      ...level,
      actors: [start],
      settings: { ...level.settings, player: { ...level.settings.player, ...player } },
    },
    placed,
  }
}

const close = (actual: Vec3 | undefined, expected: Vec3) =>
  expected.forEach((value, axis) => expect(actual?.[axis]).toBeCloseTo(value, 5))

describe('the player aids', () => {
  it('hangs the third-person arm from the eye to the seat play starts at', () => {
    // No camera actor under the start: four metres back at 1.6 m. A game mode's capsule is none
    // the game reads: the body is the engine's, the avatar's capsule unset.
    const { level, placed } = levelWith({
      mode: 'thirdPerson',
      character: { capsuleHeight: 1.8, capsuleRadius: 0.3, eyeHeight: 1.7 },
    })
    const aids = rigAidsOf(level, placed, DEFAULTS, undefined, false)
    close(aids.cage?.centre, [0, 0.88, 10])
    expect(aids.cage).toMatchObject({ height: 1.76, radius: 0.34 })
    // The engine swings the arm about the eye; no camera is drawn at its end, so it reaches it.
    close(aids.arm?.from, [0, 1.7, 10])
    close(aids.arm?.to, [0, 1.6, 14])
  })

  it('seats the mode of the project when the scene names none, as the game plays it', () => {
    const { level, placed } = levelWith({})
    const own = rigAidsOf(level, placed, DEFAULTS, undefined, false)
    const project = rigAidsOf(level, placed, DEFAULTS, { player: { mode: 'thirdPerson' } }, false)
    // First person by default: the camera is the eye, no arm; the project's, four metres back.
    expect(own.arm).toBeNull()
    close(project.arm?.to, [0, 1.6, 14])
  })

  it('reads the engine body when the level names none', () => {
    const { level, placed } = levelWith({ mode: 'firstPerson' })
    const aids = rigAidsOf(level, placed, DEFAULTS, undefined, false)
    expect(aids.cage).toMatchObject({ height: 1.76, radius: 0.34 })
  })

  /** The level of `levelWith` with a camera actor under its start, at `seat`, looking −Z. */
  function withCamera(player: Partial<Level['settings']['player']>, seat: Vec3) {
    const { level, placed } = levelWith(player)
    const camera = { ...createActor('camera'), parentId: level.actors[0].id }
    return rigAidsOf(
      { ...level, actors: [...level.actors, camera] },
      {
        positionOf: id => (id === camera.id ? seat : placed.positionOf(id)),
        turnOf: id => (id === camera.id ? LEVEL_TURN : placed.turnOf(id)),
      },
      DEFAULTS,
      undefined,
      false,
    )
  }

  it('touches the back of a camera seated in front of the eyes', () => {
    const aids = withCamera({ mode: 'firstPerson' }, [0, 1.52, 9.7])
    // From the eye straight ahead to the camera, which looks the same way: half its depth short.
    close(aids.arm?.from, [0, 1.52, 10])
    close(aids.arm?.to, [0, 1.52, 9.7 + 0.18])
  })

  it('touches the hood of a camera looking back at the body', () => {
    const aids = withCamera({ mode: 'thirdPerson' }, [0, 1.52, 14])
    close(aids.arm?.to, [0, 1.52, 14 - 0.365])
  })

  it('draws the arm as one beam from the body to the camera', () => {
    expect(armSegments({ from: [0, 1.5, 0], to: [0, 1.5, 3] })).toEqual([0, 1.5, 0, 0, 1.5, 3])
  })

  it('hangs a vehicle’s arm out of its body, to a camera drawn where no actor stands', () => {
    const car = { ...createActor('mesh'), name: 'Car' }
    const level = emptyLevel('Main')
    const scene: Level = {
      ...level,
      actors: [car],
      settings: {
        ...level.settings,
        player: { mode: 'vehicle', avatar: 'Car', camera: { distance: 8, height: 2.4 } },
      },
    }
    const placed: Placed = {
      positionOf: id => (id === car.id ? [0, 0.7, 0] : null),
      turnOf: id => (id === car.id ? LEVEL_TURN : null),
    }
    const aids = rigAidsOf(scene, placed, DEFAULTS, undefined, false)
    // From the body's centre, to eight metres behind the point the camera looks at, 2.4 m up.
    close(aids.arm?.from, [0, 0.7, 0])
    close(aids.arm?.to, [0, 3.1, 8])
    close(aids.arm?.aim, [0, 3.1, 0])
    // The beam, and the camera's four edges and four sides.
    expect(aids.arm && armSegments(aids.arm)).toHaveLength((1 + 8) * 6)
  })

  it('shows through walls only while the player start or what it holds is selected', () => {
    const { level, placed } = levelWith({ mode: 'thirdPerson' })
    const start = level.actors[0]
    const body = { ...createActor('mesh'), parentId: start.id }
    const wall = createActor('mesh')
    const scene = { ...level, actors: [start, body, wall] }
    const aids = rigAidsOf(scene, placed, DEFAULTS, undefined, false)
    expect(rigAidsSelected(scene, aids, [start.id])).toBe(true)
    expect(rigAidsSelected(scene, aids, [body.id])).toBe(true)
    expect(rigAidsSelected(scene, aids, [wall.id])).toBe(false)
    expect(rigAidsSelected(scene, aids, [])).toBe(false)
  })

  it('draws nothing without a player start', () => {
    const level = emptyLevel('Main')
    const nowhere: Placed = { positionOf: () => null, turnOf: () => null }
    expect(rigAidsOf(level, nowhere, DEFAULTS, undefined, false)).toEqual({
      cage: null,
      arm: null,
      owner: null,
    })
  })

  // An avatar's root stands where its Player Start will; a scene's first actor is no avatar, whichever
  // tab is in front.
  it('draws an avatar’s aids off its root in its own tab alone', () => {
    const body = createActor('mesh')
    const level = { ...emptyLevel('Hero'), actors: [body] }
    const placed: Placed = {
      positionOf: id => (id === body.id ? [0, 0, 0] : null),
      turnOf: id => (id === body.id ? LEVEL_TURN : null),
    }
    expect(rigAidsOf(level, placed, DEFAULTS, undefined, true)).toMatchObject({
      cage: { height: 1.76, radius: 0.34 },
      owner: body.id,
    })
    expect(rigAidsOf(level, placed, DEFAULTS, undefined, false)).toEqual({
      cage: null,
      arm: null,
      owner: null,
    })
  })

  it('cages the capsule as three r185 wires it: rings, meridians and diagonals', () => {
    const segments = capsuleCage({ centre: [0, 0.9, 0], height: 1.8, radius: 0.3 }).length / 6
    // 10 rows of 8: 8 rings of 8 (the two poles have none), 9 bands of 8 meridians and 8
    // diagonals, the diagonals at the poles counted once with the meridians they lie on.
    expect(segments).toBeGreaterThan(8 * 8 + 9 * 8)
    const ys = capsuleCage({ centre: [0, 0.9, 0], height: 1.8, radius: 0.3 }).filter(
      (_, index) => index % 3 === 1,
    )
    expect(Math.min(...ys)).toBeCloseTo(0, 5)
    expect(Math.max(...ys)).toBeCloseTo(1.8, 5)
  })
})
