import { describe, expect, it } from 'vitest'
import { ALL_ITEMS, placeableIn, type PlaceItem } from './placeItems'

const keys = (modules: Parameters<typeof placeableIn>[1]) =>
  ALL_ITEMS.filter(placeableIn('scene', modules)).map(item => item.key)

describe('what Place Actors offers of a module the project switched off', () => {
  it('leaves out the physics’ joint and the avatar’s body capsule, and nothing else', () => {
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

  it('leaves out the Fog Sphere while the fog is off, and nothing else', () => {
    const all = keys(undefined)

    expect(all).toContain('fogSphere')
    expect(keys({ fog: false })).toEqual(all.filter(key => key !== 'fogSphere'))
  })

  it('leaves out the mirror while the planar reflections are off, and nothing else', () => {
    const all = keys(undefined)

    expect(all).toContain('planarReflection')
    expect(keys({ planarReflections: false })).toEqual(
      all.filter(key => key !== 'planarReflection'),
    )
  })

  it('leaves out the cube capture while its module is off, and nothing else', () => {
    const all = keys(undefined)

    expect(all).toContain('cubeCapture')
    expect(keys({ cubeCaptures: false })).toEqual(all.filter(key => key !== 'cubeCapture'))
  })

  it('leaves out the water and what cuts it while the water is off, and nothing else', () => {
    const all = keys(undefined)

    expect(all).toEqual(expect.arrayContaining(['water', 'waterExclusion']))
    expect(keys({ water: false })).toEqual(all.filter(key => !key.startsWith('water')))
  })

  // A camera, its rail and its crane draw and hold still without the module: they stay.
  it('leaves out the Sequence Player while the animation is off, and nothing else', () => {
    const all = keys(undefined)

    expect(all).toEqual(expect.arrayContaining(['sequencePlayer', 'camera', 'cameraRail']))
    expect(keys({ animation: false })).toEqual(all.filter(key => key !== 'sequencePlayer'))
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
