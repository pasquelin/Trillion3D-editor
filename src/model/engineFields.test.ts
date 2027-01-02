import { describe, expect, it } from 'vitest'
import { engineFieldsRefused, fieldsOutOfKind, targetsOfKind } from './engineFields'
import { createActor, emptyLevel } from './factory'
import { parseLevel } from './level'

describe('the IES profile of a light', () => {
  const spot = createActor('light', { light: 'spot' })

  it('is the actor’s own field: the engine field of that name is refused, and says where', () => {
    expect(engineFieldsRefused(spot, { light: { iesProfile: 'x' } })).toContain('level.updateActor')
  })

  it('may still be taken away from an older file’s engine fields, with null', () => {
    expect(engineFieldsRefused(spot, { light: { iesProfile: null, intensity: 2 } })).toBeNull()
  })

  it('leaves a mesh sending it the refusal of its kind, which comes first', () => {
    const mesh = createActor('mesh', { shape: 'box' })
    expect(engineFieldsRefused(mesh, { light: { iesProfile: 'x' } })).toContain('takes object')
  })
})

// Both routes an agent writes a body through: engine.setActorFields and level.updateActor.
describe('the shape of a mesh body', () => {
  const crate = createActor('mesh', { shape: 'box' })

  it('is never the terrain’s height field', () => {
    const shape = { type: 'heightField' }
    expect(engineFieldsRefused(crate, { physics: { shape } })).toContain('terrain')
  })

  it('is a compound only with its parts', () => {
    expect(engineFieldsRefused(crate, { physics: { shape: { type: 'compound' } } })).toContain(
      'parts',
    )
    const parts = [{ type: 'box', halfExtents: [1, 1, 1] }]
    expect(
      engineFieldsRefused(crate, { physics: { shape: { type: 'compound', parts } } }),
    ).toBeNull()
  })

  it('may still be taken away, back to the one its geometry gives', () => {
    expect(engineFieldsRefused(crate, { physics: { shape: null } })).toBeNull()
  })

  const given = (shape: unknown) => ({ physics: { shape } })
  const terrain = {
    type: 'heightField',
    sampleCount: 3,
    quad: 1,
    heights: [0, 0, 0, 0, 0, 0, 0, 0, 0],
  }

  // The engine makes each part a primitive, and fails at play on any other.
  it('is a compound of sized primitives, the part that is not one named', () => {
    const box = { type: 'box', halfExtents: [1, 1, 1] }
    const withPart = (part: unknown) => given({ type: 'compound', parts: [box, part] })

    expect(engineFieldsRefused(crate, withPart({ type: 'sphere', radius: -1 }))).toMatch(
      /part 1.*positive radius/,
    )
    expect(engineFieldsRefused(crate, withPart(terrain))).toContain('part 1')
    expect(engineFieldsRefused(crate, withPart({ type: 'compound', parts: [box] }))).toContain(
      'part 1',
    )
    const capsule = { type: 'capsule', radius: 1, halfHeight: 0, position: [0, 1, 0] }
    expect(engineFieldsRefused(crate, withPart(capsule))).toBeNull()
  })

  // The engine reads a part's place as numbers, three and four, and fails at play on any other.
  it('places each part by three numbers and turns it by four', () => {
    const box = { type: 'box', halfExtents: [1, 1, 1] }
    const placed = (more: object) => given({ type: 'compound', parts: [box, { ...box, ...more }] })

    expect(engineFieldsRefused(crate, placed({ position: 'up' }))).toMatch(/part 1.*position/)
    expect(engineFieldsRefused(crate, placed({ position: [0, 1] }))).toMatch(/part 1.*position/)
    expect(engineFieldsRefused(crate, placed({ quaternion: [0, 0, 0] }))).toMatch(
      /part 1.*quaternion/,
    )
    expect(
      engineFieldsRefused(crate, placed({ position: [0, 1, 0], quaternion: [0, 0, 0, 1] })),
    ).toBeNull()
  })

  it('is of a type the engine makes', () => {
    expect(engineFieldsRefused(crate, given({ type: 'cone' }))).toContain('must be one of')
    expect(engineFieldsRefused(crate, given({ radius: 2 }))).toContain('must be one of')
    expect(engineFieldsRefused(crate, given({ type: 'hull' }))).toBeNull()
  })

  // What an older file left a body stays, edited: only choosing it anew is refused.
  it('keeps the type the body holds, though it could not be chosen now', () => {
    const older = { ...crate, engine: { physics: { shape: terrain } } }

    expect(engineFieldsRefused(older, given({ ...terrain, quad: 2 }))).toBeNull()
    expect(engineFieldsRefused(older, given({ type: 'cone' }))).toContain('must be one of')
  })
})

// `undersideObjects.ts:497`: the engine reads it on a compiled model's root, a rock imported.
describe('the engine fields of a compiled model', () => {
  const rock = createActor('model', { name: 'Rock' })

  it('are what it does to the grass under it, whether it moves and its load priority, alone', () => {
    expect(targetsOfKind('model')).toEqual(['object'])
    expect(fieldsOutOfKind('model', { object: { grassUnder: 'keep' } })).toEqual([])
    expect(engineFieldsRefused(rock, { object: { grassUnder: 'clear' } })).toBeNull()
    // `modeOf`: a Movable model keeps the grass under it in Auto, a rock a script moves.
    expect(fieldsOutOfKind('model', { object: { mobility: 'movable' } })).toEqual([])
    expect(engineFieldsRefused(rock, { object: { mobility: 'movable' } })).toBeNull()
    // `loadPriorityOf`: its meshes load by its root's priority, a big model first.
    expect(fieldsOutOfKind('model', { object: { loadPriority: 'high' } })).toEqual([])
    expect(engineFieldsRefused(rock, { object: { loadPriority: 'high' } })).toBeNull()
    expect(fieldsOutOfKind('model', { object: { holdout: true } })).toEqual([
      { target: 'object', field: 'holdout' },
    ])
    expect(engineFieldsRefused(rock, { object: { holdout: true } })).toContain(
      'grassUnder, mobility, loadPriority alone',
    )
    expect(engineFieldsRefused(rock, { material: { side: 'double' } })).toContain('not material')
  })

  it('are saved with the scene and read back', () => {
    const own = { grassUnder: 'keep', mobility: 'movable' }
    const kept = { ...rock, engine: { object: own } }
    const read = parseLevel(JSON.parse(JSON.stringify({ ...emptyLevel('Main'), actors: [kept] })))
    expect(read.ok && read.level.actors[0]?.engine).toEqual({ object: own })
  })
})
