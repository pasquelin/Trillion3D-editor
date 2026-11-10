import { describe, expect, it } from 'vitest'
import { createActor, emptyLevel } from '@/model/factory'
import type { Level, Vec3 } from '@/model/level'
import { capsuleCage, rigAidsOf, rigAidsSelected, type Placed } from './rigAids'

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
  it('hangs the third-person arm from the capsule to the lens of the seat play starts at', () => {
    // An arm four metres back from a pivot 2.5 m up, the capsule 1.8 tall.
    const { level, placed } = levelWith({
      mode: 'thirdPerson',
      capsuleHeight: 1.8,
      capsuleRadius: 0.3,
      camera: { distance: 4, height: 2.5 },
    })
    const aids = rigAidsOf(level, placed, DEFAULTS, undefined)
    close(aids.cage?.centre, [0, 0.9, 10])
    close(aids.arm?.from, [0, 0.9, 10])
    // The seat is (0, 2.5, 14), behind the body that looks −Z; the arm stops at the lens.
    const reach = Math.hypot(1.6, 4)
    const share = (reach - 0.365) / reach
    close(aids.arm?.to, [0, 0.9 + 1.6 * share, 10 + 4 * share])
  })

  it('seats the mode of the project when the scene names none, as the game plays it', () => {
    const { level, placed } = levelWith({ camera: { distance: 4, height: 2.5 } })
    const own = rigAidsOf(level, placed, DEFAULTS, undefined)
    const project = rigAidsOf(level, placed, DEFAULTS, { player: { mode: 'thirdPerson' } })
    // First person by default, at the eye; the project's third person, four metres back.
    close(own.arm?.to, [0, 0.88 + (0.64 - 0.365), 10])
    expect(project.arm?.to[2]).toBeGreaterThan(12)
  })

  it('reads the engine body when the level names none, and seats first person at the eye', () => {
    const { level, placed } = levelWith({ mode: 'firstPerson' })
    const aids = rigAidsOf(level, placed, DEFAULTS, undefined)
    expect(aids.cage).toMatchObject({ height: 1.76, radius: 0.34 })
    close(aids.arm?.to, [0, 0.88 + (0.64 - 0.365), 10])
  })

  it('shows through walls only while the player start or what it holds is selected', () => {
    const { level, placed } = levelWith({ mode: 'thirdPerson' })
    const start = level.actors[0]
    const body = { ...createActor('mesh'), parentId: start.id }
    const wall = createActor('mesh')
    const scene = { ...level, actors: [start, body, wall] }
    const aids = rigAidsOf(scene, placed, DEFAULTS, undefined)
    expect(rigAidsSelected(scene, aids, [start.id])).toBe(true)
    expect(rigAidsSelected(scene, aids, [body.id])).toBe(true)
    expect(rigAidsSelected(scene, aids, [wall.id])).toBe(false)
    expect(rigAidsSelected(scene, aids, [])).toBe(false)
  })

  it('draws nothing without a player start', () => {
    const level = emptyLevel('Main')
    const nowhere: Placed = { positionOf: () => null, turnOf: () => null }
    expect(rigAidsOf(level, nowhere, DEFAULTS, undefined)).toEqual({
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
