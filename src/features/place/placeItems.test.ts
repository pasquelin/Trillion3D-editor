import { describe, expect, it } from 'vitest'
import { ALL_ITEMS, placeableIn, type PlaceItem } from './placeItems'

const keys = (modules: Parameters<typeof placeableIn>[1]) =>
  ALL_ITEMS.filter(placeableIn('scene', modules)).map(item => item.key)

describe('what Place Actors offers of a module the project switched off', () => {
  it('leaves out the physics’ joint and the pawn’s body capsule, and nothing else', () => {
    const all = keys(undefined)

    expect(all).toEqual(expect.arrayContaining(['constraint', 'bodyCapsule']))
    expect(keys({ physics: false })).toEqual(
      all.filter(key => key !== 'constraint' && key !== 'bodyCapsule'),
    )
  })

  it('leaves out the Particle Effect while the particles are off, and nothing else', () => {
    const all = keys(undefined)

    expect(all).toContain('particleEffect')
    expect(keys({ particles: false })).toEqual(all.filter(key => key !== 'particleEffect'))
  })

  // `weather` stands for any module: an item says its own, and goes while it is off.
  it('leaves out an item of any module off, wherever it would land', () => {
    const rain: PlaceItem = {
      key: 'rain',
      label: 'details.kinds.particleEffect',
      description: 'place.descriptions.particleEffect',
      icon: '',
      input: { kind: 'particleEffect' },
      module: 'weather',
    }

    expect(placeableIn('scene', { weather: false })(rain)).toBe(false)
    expect(placeableIn('stage', { weather: false })(rain)).toBe(false)
    expect(placeableIn('scene', { physics: false })(rain)).toBe(true)
  })
})
