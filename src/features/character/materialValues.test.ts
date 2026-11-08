import type { SceneMaterial } from 'trillion3d'
import { describe, expect, it } from 'vitest'
import { hexToLinear } from '@shared/color'
import {
  blendWaitsForSave,
  materialFieldsOf,
  valuesOfEngine,
  withMaterialChanges,
  type MaterialValues,
} from './materialValues'

const FILE = {
  asset: { version: '2.0' },
  materials: [
    {
      name: 'Wood',
      pbrMetallicRoughness: {
        baseColorFactor: [0.1, 0.2, 0.3, 0.4],
        baseColorTexture: { index: 2 },
      },
      extensions: { KHR_materials_emissive_strength: { emissiveStrength: 5 }, Other: {} },
    },
    { name: 'Steel' },
  ],
}

const VALUES: MaterialValues = {
  color: '#ffffff',
  opacity: 1,
  metalness: 0,
  roughness: 1,
  emissive: '#000000',
  alphaMode: 'opaque',
  alphaCutoff: 0.5,
}

describe('a material written into a glTF', () => {
  it('changes what was named, by its name, and keeps the rest', () => {
    const next = withMaterialChanges(FILE, new Map([['Wood', { roughness: 0.3 }]]))

    expect(next).toEqual({
      ...FILE,
      materials: [
        {
          ...FILE.materials[0],
          pbrMetallicRoughness: {
            ...FILE.materials[0]?.pbrMetallicRoughness,
            roughnessFactor: 0.3,
          },
        },
        { name: 'Steel' },
      ],
    })
  })

  it('keeps the alpha when the colour changes, and the colour when the opacity does', () => {
    const coloured = withMaterialChanges(FILE, new Map([['Wood', { color: '#808080' }]]))
    const faded = withMaterialChanges(FILE, new Map([['Wood', { opacity: 0.7 }]]))

    expect(coloured.materials).toMatchObject([
      { pbrMetallicRoughness: { baseColorFactor: [...hexToLinear('#808080'), 0.4] } },
      {},
    ])
    expect(faded.materials).toMatchObject([
      { pbrMetallicRoughness: { baseColorFactor: [0.1, 0.2, 0.3, 0.7] } },
      {},
    ])
  })

  it('gives a material with no factor white as its starting colour', () => {
    const next = withMaterialChanges(FILE, new Map([['Steel', { opacity: 0.5 }]]))

    expect(next.materials).toMatchObject([
      {},
      { pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 0.5] } },
    ])
  })

  it('drops the strength that would multiply a chosen emission, not other extensions', () => {
    const next = withMaterialChanges(FILE, new Map([['Wood', { emissive: '#ffffff' }]]))

    expect(next.materials).toMatchObject([
      { emissiveFactor: [1, 1, 1], extensions: { Other: {} } },
      {},
    ])
    expect(JSON.stringify(next)).not.toContain('emissiveStrength')
  })

  it('writes the transparency as glTF spells it', () => {
    const next = withMaterialChanges(
      FILE,
      new Map([['Steel', { alphaMode: 'mask', alphaCutoff: 0.2 }]]),
    )

    expect(next.materials).toMatchObject([{}, { alphaMode: 'MASK', alphaCutoff: 0.2 }])
  })

  it('refuses a change to a name the file now says twice', () => {
    const twice = { materials: [{ name: 'Wood' }, { name: 'Wood' }] }

    expect(() => withMaterialChanges(twice, new Map([['Wood', { opacity: 0 }]]))).toThrow(
      /no longer holds one Wood/,
    )
  })

  it('refuses a change to a material the file no longer holds', () => {
    expect(() => withMaterialChanges(FILE, new Map([['Skin', { opacity: 0 }]]))).toThrow(
      /no longer holds one Skin/,
    )
    expect(() =>
      withMaterialChanges({ asset: { version: '2.0' } }, new Map([['Wood', { opacity: 0 }]])),
    ).toThrow(/no longer holds one Wood/)
  })
})

describe('the fields of a material', () => {
  const blockedOf = (values: MaterialValues, inSource = true) =>
    Object.fromEntries(
      materialFieldsOf(values, values, inSource).map(field => [field.name, field.blocked]),
    )

  it('wait on the transparency that reads them', () => {
    expect(blockedOf(VALUES)).toMatchObject({
      color: undefined,
      opacity: 'character.needs.blendFirst',
      alphaCutoff: 'character.needs.maskFirst',
    })
    expect(blockedOf({ ...VALUES, alphaMode: 'blend' })).toMatchObject({ opacity: undefined })
    expect(blockedOf({ ...VALUES, alphaMode: 'mask' })).toMatchObject({ alphaCutoff: undefined })
  })

  it('all wait when no change could be saved', () => {
    expect(new Set(Object.values(blockedOf(VALUES, false)))).toEqual(
      new Set(['character.needs.materialSource']),
    )
  })

  it('say a move in or out of blend waits for the save, and only that move', () => {
    const blend: MaterialValues = { ...VALUES, alphaMode: 'blend' }
    const mask: MaterialValues = { ...VALUES, alphaMode: 'mask' }

    expect(blendWaitsForSave(VALUES, blend)).toBe(true)
    expect(blendWaitsForSave(blend, VALUES)).toBe(true)
    expect(blendWaitsForSave(VALUES, mask)).toBe(false)
    expect(blendWaitsForSave(blend, { ...blend, opacity: 0.4 })).toBe(false)
  })

  it('reset to what the file holds', () => {
    const fields = materialFieldsOf({ ...VALUES, roughness: 0.2 }, VALUES, true)

    expect(fields.find(field => field.name === 'roughness')).toMatchObject({
      value: 0.2,
      fallback: 1,
    })
  })
})

describe('a material read from the engine', () => {
  const read = (alphaMode: SceneMaterial['alphaMode'], alphaCutoff: number) =>
    valuesOfEngine({
      id: '0',
      name: 'Wood',
      baseColor: [1, 1, 1],
      opacity: 1,
      metalness: 0,
      roughness: 1,
      emissive: [0, 0, 0],
      alphaMode,
      alphaCutoff,
      tiling: [1, 1],
      side: 'front',
    })

  it("has its own threshold when it is a cutout, and glTF's until then", () => {
    expect(read('mask', 0.2).alphaCutoff).toBe(0.2)
    expect(read('opaque', 0).alphaCutoff).toBe(0.5)
  })
})
