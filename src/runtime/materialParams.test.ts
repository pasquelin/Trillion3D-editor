import { describe, expect, it } from 'vitest'
import { meshActor } from '@/model/factory'
import type { MaterialDesc, MaterialKind } from '@/model/level'
import { materialRecipe, slotsOf } from './materialParams'

const base: MaterialDesc = meshActor('box', 'Crate').material

describe('a material as the engine makes it', () => {
  it('is a standard surface when the scene names no kind, as scenes saved before did', () => {
    const recipe = materialRecipe(base, false)

    expect(recipe.member).toBe('meshStandard')
    expect(recipe.parameters).toMatchObject({
      color: base.color,
      roughness: base.roughness,
      metalness: base.metalness,
      opacity: 1,
      transparent: false,
      side: 'front',
    })
  })

  it('makes each kind with its own engine member', () => {
    const kinds: MaterialKind[] = ['physical', 'basic', 'lambert', 'phong', 'toon', 'shadow']
    const members = kinds.map(kind => materialRecipe({ ...base, kind }, false).member)

    expect(members).toEqual([
      'meshPhysical',
      'meshBasic',
      'meshLambert',
      'meshPhong',
      'meshToon',
      'shadow',
    ])
  })

  it('passes glass, varnish and cloth to the physical kind alone', () => {
    const glass: MaterialDesc = { ...base, transmission: 0.9, ior: 1.33, clearcoat: 0.5 }

    expect(materialRecipe({ ...glass, kind: 'physical' }, false).parameters).toMatchObject({
      transmission: 0.9,
      ior: 1.33,
      clearcoat: 0.5,
    })
    // A standard surface given them would turn physical in the engine: what it shows must be
    // what its kind says.
    expect(materialRecipe(glass, false).parameters).not.toHaveProperty('transmission')
  })

  it('gives the shininess to the plastic kind, and metal and roughness to none of the others', () => {
    const phong = materialRecipe({ ...base, kind: 'phong', shininess: 80 }, false).parameters

    expect(phong.shininess).toBe(80)
    expect(phong).not.toHaveProperty('roughness')
  })

  it('lets what is behind show through below full opacity, and always for a shadow catcher', () => {
    expect(materialRecipe({ ...base, opacity: 0.4 }, false).parameters.transparent).toBe(true)
    expect(materialRecipe({ ...base, kind: 'shadow' }, false).parameters).toMatchObject({
      transparent: true,
      opacity: 0.5,
    })
  })

  it('reads the maps the kind reads, in the studio’s order', () => {
    const dressed: MaterialDesc = {
      ...base,
      map: 'Images/Brick.png',
      normalMap: 'Images/Brick_N.png',
      roughnessMap: 'Images/Brick_R.png',
      clearcoatMap: 'Images/Coat.png',
    }

    expect(materialRecipe(dressed, false).maps).toEqual([
      ['map', 'Images/Brick.png'],
      ['normalMap', 'Images/Brick_N.png'],
      ['roughnessMap', 'Images/Brick_R.png'],
    ])
    expect(materialRecipe({ ...dressed, kind: 'physical' }, false).maps).toContainEqual([
      'clearcoatMap',
      'Images/Coat.png',
    ])
    // An unlit surface has no light for a normal to bend.
    expect(materialRecipe({ ...dressed, kind: 'basic' }, false).maps).toEqual([
      ['map', 'Images/Brick.png'],
    ])
  })

  it('makes the material of the matter its body is set to, which the engine reads only then', () => {
    const parameters = materialRecipe(base, false, {
      physics: 'rubber',
      density: 900,
      side: 'back',
    }).parameters

    expect(parameters).toMatchObject({ physics: 'rubber', density: 900 })
    // The other engine fields are written on the made material (`build.ts`), not passed.
    expect(parameters.side).toBe('front')
  })

  it('lights skin, eyes and leaves by their shading model, as the engine does without a graph', () => {
    const leaf = materialRecipe(
      { ...base, shadingModel: 'twoSidedFoliage', subsurfaceColor: '#40ff40', irisMask: 0.5 },
      false,
    ).parameters
    const eye = materialRecipe({ ...base, shadingModel: 'eye', irisMask: 0.4 }, false).parameters

    expect(leaf).toMatchObject({
      shadingModel: 'twoSidedFoliage',
      subsurfaceColor: '#40ff40',
      // A leaf is lit through: both its faces drawn.
      side: 'double',
    })
    expect(leaf).not.toHaveProperty('irisMask')
    expect(eye).toMatchObject({ shadingModel: 'eye', irisMask: 0.4 })
    // A matte kind has no shading model of its own to take.
    expect(
      materialRecipe({ ...base, kind: 'lambert', shadingModel: 'eye' }, false).parameters,
    ).not.toHaveProperty('shadingModel')
  })

  it('draws the edges alone, or the facets, when asked', () => {
    expect(
      materialRecipe({ ...base, wireframe: true, flatShading: true }, false).parameters,
    ).toMatchObject({ wireframe: true, flatShading: true })
    expect(materialRecipe(base, false).parameters).not.toHaveProperty('wireframe')
  })

  it('offers no slot to the shadow catcher, which draws no picture', () => {
    expect(slotsOf('shadow')).toEqual([])
    expect(slotsOf('lambert')).not.toContain('roughnessMap')
  })
})
