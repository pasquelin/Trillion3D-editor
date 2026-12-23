import { describe, expect, it } from 'vitest'
import { duplicateActors } from './edits'
import { createActor, emptyLevel } from './factory'
import { parseLevel, type Actor } from './level'
import {
  floatingWater,
  newWaterDrawing,
  presetOf,
  surfaceCuts,
  WATER_DEFAULTS,
  WATER_PRESET_NAMES,
  WATER_PRESETS,
  waterVolume,
  wavesOf,
  type WaterActor,
} from './water'

function water(fields: Partial<WaterActor> = {}): WaterActor {
  const actor = createActor('water')
  if (actor.kind !== 'water') throw new Error('not a water')
  return { ...actor, ...fields }
}

describe('a Water', () => {
  it('is a lake when placed, and keeps the look of each preset', () => {
    expect(presetOf(water())).toBe('lake')
    for (const name of WATER_PRESET_NAMES)
      expect(presetOf(water(WATER_PRESETS[name].look))).toBe(name)
    expect(presetOf(water({ visibility: 7 }))).toBeNull()
  })

  it('has presets the schema of the scene takes', () => {
    for (const name of WATER_PRESET_NAMES) {
      const level = { ...emptyLevel('Lake'), actors: [water(WATER_PRESETS[name].look)] }
      const read = parseLevel(level)
      expect(read.ok && read.level.actors[0]).toMatchObject(WATER_PRESETS[name].look)
    }
  })

  it('gives a white floor its tint at the visibility asked', () => {
    const { absorption } = waterVolume({ tint: '#808080', visibility: 5, cloudiness: 0 })
    // #808080 is 21.6 % of the light.
    expect(Math.exp(-absorption[0] * 500)).toBeCloseTo(0.216, 2)
  })

  it('takes a black tint without an endless absorption', () => {
    const { absorption } = waterVolume({ tint: '#000000', visibility: 1, cloudiness: 0 })
    expect(absorption.every(Number.isFinite)).toBe(true)
  })

  it('has waves as high as asked together, and none when still', () => {
    const heights = wavesOf({ ...WATER_DEFAULTS, waveHeight: 2 }).map(wave => wave.amplitude)
    expect(heights.reduce((sum, height) => sum + height, 0)).toBeCloseTo(2)
    expect(wavesOf({ ...WATER_DEFAULTS, waveHeight: 0 })).toEqual([])
  })

  it('is cut fine enough for its waves, within a limit', () => {
    expect(surfaceCuts({ ...WATER_DEFAULTS, waveHeight: 0 })).toEqual([1, 1])
    expect(surfaceCuts({ ...WATER_DEFAULTS, width: 5000, length: 1 })).toEqual([256, 7])
  })
})

describe('the water the bodies float in', () => {
  const pick = (...actors: Actor[]) => floatingWater({ actors })?.id

  it('is the highest priority that shows, the first among equals', () => {
    const [first, second] = [water({ id: 'a' }), water({ id: 'b' })]
    expect(pick(first, second)).toBe('a')
    expect(pick(first, { ...second, overlapPriority: 1 })).toBe('b')
    expect(pick({ ...first, visible: false }, second)).toBe('b')
    expect(pick()).toBeUndefined()
  })

  it('is none that a hidden parent hides', () => {
    const house: Actor = { ...createActor('group'), id: 'house', visible: false }
    expect(pick(house, water({ parentId: 'house' }))).toBeUndefined()
  })
})

it('turns on what draws a new water only where nothing was said of it', () => {
  expect(newWaterDrawing({})).toEqual({ thinWaterCaustics: true, thinWaterRipples: true })
  expect(newWaterDrawing({ thinWaterCaustics: false })).toEqual({ thinWaterRipples: true })
})

it('names the copy of a water in the copy of what cuts it', () => {
  const box = createActor('waterExclusion')
  if (box.kind !== 'waterExclusion') throw new Error('not an exclusion')
  const level = {
    ...emptyLevel('Lake'),
    actors: [water({ id: 'lake' }), { ...box, id: 'box', waters: ['lake'] }],
  }
  const { actors } = duplicateActors(level, ['lake', 'box']).level
  const lakes = actors.filter(one => one.kind === 'water').map(one => one.id)
  const boxes = actors.flatMap(one => (one.kind === 'waterExclusion' ? [one.waters] : []))
  expect(boxes).toEqual([['lake'], [lakes[1]]])
})
