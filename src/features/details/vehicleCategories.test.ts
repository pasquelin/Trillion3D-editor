import { describe, expect, it } from 'vitest'
import type { EngineSchema } from '@/engine/engineSchema'
import { meshActor } from '@/model/factory'
import type { Actor, JsonValue } from '@/model/level'
import schemaJson from '../../../public/engine/schema.json'
import {
  hiddenNames,
  placedFields,
  placedNames,
  unplacedFields,
  VEHICLE_PARTS,
  type Place,
} from './engineCategories'
import { worldFacts } from './engineWorld'

// The generated file, read as the editor fetches it.
const schema = schemaJson as unknown as EngineSchema
const fields = schema.objects.vehicle

/** A dynamic body made a vehicle of `kind`, its machine's fields `own` set. */
const vehicle = (kind: string, own: Record<string, JsonValue> = {}): Actor => ({
  ...meshActor('box', 'Car'),
  physics: 'dynamic',
  engine: { vehicle: { kind, wheels: [], ...own } },
})

/** The rows `place` draws for `actor`. */
const drawn = (actor: Actor, place: Place) =>
  placedFields(schema, actor, place).flatMap(group => Object.keys(group.fields))
/** Every row of the vehicle's own sections. */
const everyRow = (actor: Actor) => VEHICLE_PARTS.flatMap(part => drawn(actor, part))
const KINDS = Object.keys(schema.vehicleKinds)
/** The solver's own iterations and rank, and its switch: what Engine (advanced) keeps. */
const ADVANCED = ['enabled', 'solverPriority', 'velocitySteps', 'positionSteps']

describe('a vehicle’s fields in Details', () => {
  it('reads the three kinds the engine makes', () => {
    expect(KINDS).toEqual(['car', 'motorcycle', 'tracked'])
  })

  it('places every field of the machine once, each the engine declares', () => {
    const placed = placedNames('vehicle')
    expect(new Set(placed).size).toBe(placed.length)
    expect(placed.filter(name => !(name in fields))).toEqual([])
    const left = Object.keys(fields).filter(
      name => !placed.includes(name) && !hiddenNames('vehicle').includes(name),
    )
    expect(left.sort()).toEqual([...ADVANCED].sort())
  })

  it.each(KINDS)('leaves a %s only the solver’s own to Engine (advanced)', kind => {
    const unplaced = unplacedFields(schema, vehicle(kind)).flatMap(group =>
      Object.keys(group.fields),
    )
    expect(unplaced.sort()).toEqual([...ADVANCED].sort())
  })

  it('draws each kind only what it reads', () => {
    expect(drawn(vehicle('car'), 'vehicleLean')).toEqual([])
    expect(drawn(vehicle('car'), 'vehicleTracks')).toEqual([])
    expect(drawn(vehicle('motorcycle'), 'vehicleLean')).toContain('leanFrequency')
    expect(drawn(vehicle('tracked'), 'vehicleTracks')).toContain('sprockets')
    expect(everyRow(vehicle('tracked'))).not.toContain('brakeTorque')
  })

  it('places the new parts of the machine in their own sections', () => {
    const car = vehicle('car')
    expect(drawn(car, 'vehicleTyres')).toEqual(
      expect.arrayContaining(['rollingResistance', 'marks']),
    )
    expect(drawn(car, 'vehicleAssists')).toEqual(
      expect.arrayContaining(['tractionLimit', 'antiLock', 'steerGrip', 'pedalTime', 'coastBrake']),
    )
    expect(drawn(car, 'vehicleChassis')).toContain('airDrag')
    expect(drawn(car, 'vehicleEngine')).toEqual(
      expect.arrayContaining(['engineInertia', 'engineBraking']),
    )
    expect(drawn(car, 'vehicleGearbox')).toEqual(
      expect.arrayContaining(['gearbox', 'differentials']),
    )
  })
})

describe('a vehicle’s rows the engine refuses together', () => {
  it('draws each of a pair only while the other is unset', () => {
    expect(drawn(vehicle('car', { maxTorque: 400 }), 'vehicleEngine')).not.toContain('torquePerKg')
    const split = drawn(vehicle('car', { differentials: [] }), 'vehicleGearbox')
    expect(split).not.toContain('drive')
    expect(split).not.toContain('finalDrive')
    expect(drawn(vehicle('car', { drive: 'all' }), 'vehicleGearbox')).not.toContain('differentials')
    const sprung = drawn(vehicle('car', { suspensionStiffness: 30000 }), 'vehicleSuspension')
    expect(sprung).not.toContain('suspensionFrequency')
    expect(drawn(vehicle('car', { antiRoll: 0.5 }), 'vehicleSuspension')).not.toContain(
      'antiRollBars',
    )
  })

  it('draws a gearbox’s shift points and its coasting only on an automatic one', () => {
    const manual = vehicle('car', { gearbox: 'manual' })
    expect(drawn(manual, 'vehicleGearbox')).not.toContain('shiftUpRPM')
    expect(drawn(manual, 'vehicleAssists')).not.toContain('coastBrake')
    expect(drawn(vehicle('car'), 'vehicleGearbox')).toContain('shiftUpRPM')
  })

  it('draws a cast’s rounding on a cylinder, its steepest slope on a ray or a sphere', () => {
    expect(drawn(vehicle('car'), 'vehicleChassis')).toContain('wheelCastRounding')
    expect(drawn(vehicle('car'), 'vehicleChassis')).not.toContain('maxWheelSlope')
    // A tracked vehicle casts a ray, its machine's own.
    expect(drawn(vehicle('tracked'), 'vehicleChassis')).toContain('maxWheelSlope')
    expect(drawn(vehicle('car', { wheelCast: 'sphere' }), 'vehicleChassis')).not.toContain(
      'wheelCastRounding',
    )
  })
})

describe('a vehicle’s lists and its marks', () => {
  const itemsOf = (actor: Actor, place: Place, name: string) => {
    const group = placedFields(schema, actor, place).find(one => name in one.fields)
    return Object.keys(group?.fields[name]?.items?.properties ?? {})
  }

  it('describes each list as a list of objects with the fields the engine declares', () => {
    expect(fields.differentials?.items?.properties).toBeDefined()
    expect(Object.keys(fields.differentials?.items?.properties ?? {}).sort()).toEqual(
      ['left', 'limitedSlip', 'ratio', 'right', 'split', 'torqueShare'].sort(),
    )
    expect(Object.keys(fields.antiRollBars?.items?.properties ?? {}).sort()).toEqual(
      ['left', 'right', 'stiffness'].sort(),
    )
    expect(fields.wheelSpecs?.items?.properties?.grip).toMatchObject({ type: 'number' })
    expect(fields.wheelSpecs?.items?.properties?.suspensionDirection).toMatchObject({
      type: 'array',
      minItems: 3,
      maxItems: 3,
    })
  })

  it('draws a wheel’s own spec with only the fields its kind reads', () => {
    expect(itemsOf(vehicle('car'), 'vehicle', 'wheelSpecs')).toContain('grip')
    expect(itemsOf(vehicle('car'), 'vehicle', 'wheelSpecs')).not.toContain('trackGrip')
    expect(itemsOf(vehicle('tracked'), 'vehicle', 'wheelSpecs')).toContain('trackGrip')
  })

  it('gives a new item its declared defaults, its wheels left to fill, each list its bound', () => {
    const [differential, bar] = [fields.differentials, fields.antiRollBars]
    expect(differential?.items?.properties?.ratio?.default).toBeTypeOf('number')
    expect(differential?.items?.properties?.left?.default).toBeUndefined()
    expect(bar?.items?.properties?.stiffness?.default).toBeTypeOf('number')
    expect(bar?.items?.properties?.right?.default).toBeUndefined()
    expect(differential?.maxItems).toBe(8)
    expect(bar?.maxItems).toBe(8)
    expect(fields.gears?.maxItems).toBe(16)
    expect(fields.wheelSpecs?.items?.properties?.lateralGrip?.maxItems).toBe(8)
  })

  it('types a vector and a curve from their declarations, not from a machine’s value', () => {
    expect(fields.gravity).toMatchObject({ type: 'array', minItems: 3, maxItems: 3 })
    expect(fields.sprockets).toMatchObject({ type: 'array', minItems: 2, maxItems: 2 })
    expect(fields.torqueCurve?.items).toMatchObject({ type: 'array', minItems: 2, maxItems: 2 })
  })
})

describe('what a tyre leaves, while the tyre marks run', () => {
  const marksOff = worldFacts(schema, {}, false, { marks: false })
  /** The rows `place` draws for `actor` with the tyre marks switched off. */
  const drawnOff = (actor: Actor, place: Place) =>
    placedFields(schema, actor, place, marksOff).flatMap(group => Object.keys(group.fields))

  it('draws a vehicle’s marks, none while they are off', () => {
    expect(drawn(vehicle('car'), 'vehicleTyres')).toContain('marks')
    expect(drawnOff(vehicle('car'), 'vehicleTyres')).not.toContain('marks')
  })

  it('draws a body’s rubber and print, and its material’s, none while they are off', () => {
    const crate: Actor = { ...meshActor('box', 'Crate'), physics: 'dynamic' }
    /** The rows of `target` the Physics section draws for `actor`. */
    const rowsOf = (target: string, facts?: ReturnType<typeof worldFacts>) =>
      Object.keys(
        placedFields(schema, crate, 'physics', facts).find(group => group.target === target)
          ?.fields ?? {},
      )
    for (const target of ['material', 'physics']) {
      expect(rowsOf(target), target).toEqual(expect.arrayContaining(['rubber', 'print']))
      expect(rowsOf(target, marksOff), target).not.toContain('rubber')
      expect(rowsOf(target, marksOff), target).not.toContain('print')
    }
    expect(hiddenNames('material')).not.toContain('rubber')
    expect(drawn(crate, 'physics').filter(name => name === 'print')).toHaveLength(2)
  })

  it('holds the marks as an object of their six fields, each with its declared default', () => {
    const marks = fields.marks
    expect(marks?.type).toBe('object')
    expect(Object.keys(marks?.properties ?? {}).sort()).toEqual(
      ['contactWidth', 'enabled', 'loadRest', 'slideFull', 'slideStart', 'treadPitch'].sort(),
    )
    expect(marks?.properties?.slideStart).toMatchObject({
      type: 'number',
      default: 1.5,
      unit: 'metresPerSecond',
    })
    expect(marks?.properties?.enabled).toMatchObject({ type: 'boolean', default: true })
  })
})

describe('what a vehicle sounds like, while the vehicle sounds run', () => {
  const soundsOff = worldFacts(schema, {}, false, { vehicleSounds: false })

  it.each(KINDS)('draws a %s’s sound once, in its engine', kind => {
    expect(everyRow(vehicle(kind)).filter(name => name === 'sound')).toEqual(['sound'])
    expect(drawn(vehicle(kind), 'vehicleEngine')).toContain('sound')
  })

  it('draws none while they are off, nor leaves it to Engine (advanced)', () => {
    const car = vehicle('car')
    const rows = [
      ...VEHICLE_PARTS.flatMap(part => placedFields(schema, car, part, soundsOff)),
      ...unplacedFields(schema, car, soundsOff),
    ].flatMap(group => Object.keys(group.fields))
    expect(rows).not.toContain('sound')
  })

  it('holds the sound as an object of its five fields, each with its declared default', () => {
    const sound = fields.sound
    expect(sound?.type).toBe('object')
    expect(Object.keys(sound?.properties ?? {}).sort()).toEqual(
      ['cylinders', 'enabled', 'strokes', 'timbre', 'volume'].sort(),
    )
    expect(sound?.properties?.enabled).toMatchObject({ type: 'boolean', default: true })
    // None: its kind's own engine.
    expect(sound?.properties?.cylinders).toMatchObject({ type: 'number', default: null })
    // Its two alone, a choice: a 3 would leave the vehicle refused whole when the game starts.
    expect(sound?.properties?.strokes).toMatchObject({ type: 'number', enum: [2, 4], default: 4 })
    expect(sound?.properties?.timbre).toMatchObject({ type: 'number', default: 0.5 })
    expect(sound?.properties?.volume).toMatchObject({ type: 'number', default: 1 })
  })
})
