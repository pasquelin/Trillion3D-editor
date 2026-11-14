import { describe, expect, it } from 'vitest'
import { createActor, lightActor } from '@/model/factory'
import type { ActorOf, ConstraintActor, LightActor, LightType, MaterialDesc } from '@/model/level'
import {
  cameraFields,
  cameraFocusFields,
  cameraLensFields,
  cameraLensPatch,
  constraintFields,
  lightFields,
  materialFields,
  materialWaitsOn,
  physicalFields,
} from './propertyFields'

const BASE: MaterialDesc = { color: '#ffffff', roughness: 0.5, metalness: 0 }
/** The rows that act, the ones that wait on another left aside. */
const names = (fields: readonly { name: string; blocked?: string }[]) =>
  fields.filter(field => !field.blocked).map(field => field.name)
const rows = (material: Partial<MaterialDesc>) => names(materialFields({ ...BASE, ...material }))
const glass = (material: Partial<MaterialDesc>) =>
  names(physicalFields({ ...BASE, kind: 'physical', ...material }))
const waits = (material: Partial<MaterialDesc>, name: string) =>
  [
    ...materialFields({ ...BASE, ...material }),
    ...physicalFields({ ...BASE, kind: 'physical', ...material }),
  ].find(field => field.name === name)?.blocked

describe('a material’s rows that wait on another, greyed and saying what to do', () => {
  it('stay in sight with the sentence that frees them', () => {
    expect(waits({}, 'emissiveIntensity')).toBe('details.needs.say.emissiveColor')
    expect(waits({ emissive: '#ff8800' }, 'emissiveIntensity')).toBeUndefined()
    expect(waits({}, 'ior')).toBe('details.needs.say.transmissionFirst')
    expect(waits({}, 'thickness')).toBe('details.needs.say.transmissionFirst')
    expect(waits({ transmission: 0.5 }, 'ior')).toBeUndefined()
    expect(waits({}, 'clearcoatRoughness')).toBe('details.needs.say.clearcoatFirst')
    expect(waits({ clearcoat: 1 }, 'clearcoatRoughness')).toBeUndefined()
    expect(waits({}, 'sheen')).toBeUndefined()
    expect(waits({}, 'sheenColor')).toBe('details.needs.say.sheenFirst')
    expect(waits({ clearcoat: 1 }, 'sheen')).toBe('details.needs.say.noVarnishNorGlass')
    expect(waits({ transmission: 1, sheen: 1 }, 'sheenColor')).toBe(
      'details.needs.say.noVarnishNorGlass',
    )
  })

  it('stay out where the kind reads no such thing', () => {
    expect(materialFields({ ...BASE, kind: 'basic' }).map(field => field.name)).not.toContain(
      'flatShading',
    )
  })
})

describe('a material’s rows, each acting only while it changes the image', () => {
  it('ask for an intensity once the surface gives off a colour: black times anything is black', () => {
    expect(rows({})).not.toContain('emissiveIntensity')
    expect(rows({ emissive: '#000000' })).not.toContain('emissiveIntensity')
    expect(rows({ emissive: '#ff8800' })).toContain('emissiveIntensity')
  })

  it('offer facets only where light reads the surface’s normals', () => {
    expect(rows({ kind: 'standard' })).toContain('flatShading')
    expect(rows({ kind: 'basic' })).not.toContain('flatShading')
    expect(rows({ kind: 'basic' })).toContain('wireframe')
  })

  it('bend light and give it a depth only on a surface it passes through', () => {
    expect(glass({})).not.toContain('ior')
    expect(glass({})).not.toContain('thickness')
    expect(glass({ transmission: 0.5 })).toEqual(expect.arrayContaining(['ior', 'thickness']))
  })

  it('roughen a varnish only while there is one', () => {
    expect(glass({})).not.toContain('clearcoatRoughness')
    expect(glass({ clearcoat: 1 })).toContain('clearcoatRoughness')
  })

  it('tint and spread a cloth’s fuzz only while there is some', () => {
    expect(glass({})).toContain('sheen')
    expect(glass({})).not.toContain('sheenColor')
    expect(glass({})).not.toContain('sheenRoughness')
    expect(glass({ sheen: 1 })).toEqual(expect.arrayContaining(['sheenColor', 'sheenRoughness']))
  })

  it('drop the cloth altogether where glass or varnish takes the surface first', () => {
    for (const taken of [{ transmission: 0.5 }, { clearcoat: 1 }, { transmission: 1, sheen: 1 }]) {
      const shown = glass(taken)
      expect(shown).not.toContain('sheen')
      expect(shown).not.toContain('sheenColor')
      expect(shown).not.toContain('sheenRoughness')
    }
  })

  it('name a light’s strength in the unit it is in, and read its colour as a light’s', () => {
    const light = (type: LightType, fields: Record<string, string | boolean> = {}): LightActor => ({
      ...lightActor(type, type),
      engine: { light: fields },
    })
    const words = (one: LightActor, name: string) =>
      lightFields(one).find(field => field.name === name)?.words

    expect(words(light('directional'), 'intensity')).toBe('intensityLux')
    expect(words(light('point', { intensityUnits: 'candelas' }), 'intensity')).toBe(
      'intensityCandelas',
    )
    expect(words(light('point', { intensityUnits: 'ev' }), 'intensity')).toBe('intensityEv')
    expect(words(light('ambient'), 'intensity')).toBeUndefined()
    expect(words(light('point'), 'color')).toBe('lightColor')
    // Falling off by its own exponent, a bulb's number has no unit left.
    expect(
      words(light('point', { intensityUnits: 'candelas', inverseSquared: false }), 'intensity'),
    ).toBeUndefined()
  })

  it('grey a spring’s damping until there is a spring, a joint without one leaving both out', () => {
    const joint = (change: Partial<ConstraintActor> = {}): ConstraintActor => {
      const fresh = createActor('constraint')
      if (fresh.kind !== 'constraint') throw new Error('a constraint')
      return { ...fresh, ...change }
    }
    const damping = (one: ConstraintActor) =>
      constraintFields(one).find(field => field.name === 'springDamping')

    expect(damping(joint())?.blocked).toBe('details.needs.say.springFirst')
    expect(damping(joint({ springFrequency: 2 }))?.blocked).toBeUndefined()
    expect(damping(joint({ joint: 'point' }))).toBeUndefined()
  })

  it('hold a spot’s inner angle to its opening, and give it back what it holds unset', () => {
    const spot: LightActor = { ...lightActor('spot', 'Spot'), angle: 40, innerAngle: 10 }
    const inner = lightFields(spot).find(field => field.name === 'innerAngle')

    expect(inner?.spec).toMatchObject({ control: 'slider', min: 0, max: 40 })
    expect(inner?.fallback).toBe(24)
  })

  it('always offer what turns each feature on', () => {
    expect(glass({})).toEqual(
      expect.arrayContaining(['transmission', 'clearcoat', 'specularIntensity']),
    )
  })
})

describe('materialWaitsOn, the map slots', () => {
  const slotWaits = (material: Partial<MaterialDesc>, slot: string) =>
    materialWaitsOn({ ...BASE, ...material }, slot)

  it('holds a map whose factor is 0, which it could only multiply', () => {
    expect(slotWaits({}, 'metalnessMap')).toBe('details.needs.say.metalnessFirst')
    expect(slotWaits({ metalness: 0.5 }, 'metalnessMap')).toBeUndefined()
    expect(slotWaits({ roughness: 0 }, 'roughnessMap')).toBe('details.needs.say.roughnessFirst')
    expect(slotWaits({}, 'roughnessMap')).toBeUndefined()
    expect(slotWaits({}, 'emissiveMap')).toBe('details.needs.say.emissiveColor')
    expect(slotWaits({ emissive: '#ff0000' }, 'emissiveMap')).toBeUndefined()
    expect(slotWaits({ emissive: '#ff0000', emissiveIntensity: 0 }, 'emissiveMap')).toBe(
      'details.needs.say.emissiveStrengthFirst',
    )
    // The strength stays free: it is what frees the map.
    expect(
      slotWaits({ emissive: '#ff0000', emissiveIntensity: 0 }, 'emissiveIntensity'),
    ).toBeUndefined()
  })

  it('holds the maps of a lobe that is off', () => {
    for (const slot of ['clearcoatMap', 'clearcoatRoughnessMap', 'clearcoatNormalMap']) {
      expect(slotWaits({}, slot)).toBe('details.needs.say.clearcoatFirst')
      expect(slotWaits({ clearcoat: 1 }, slot)).toBeUndefined()
    }
    for (const slot of ['sheenColorMap', 'sheenRoughnessMap']) {
      expect(slotWaits({}, slot)).toBe('details.needs.say.sheenFirst')
      expect(slotWaits({ sheen: 1 }, slot)).toBeUndefined()
      expect(slotWaits({ sheen: 1, clearcoat: 1 }, slot)).toBe(
        'details.needs.say.noVarnishNorGlass',
      )
    }
  })

  it('holds the specular map until a specular is declared, even one of 0', () => {
    expect(slotWaits({}, 'specularIntensityMap')).toBe('details.needs.say.specularFirst')
    expect(slotWaits({ specularIntensity: 0.5 }, 'specularIntensityMap')).toBeUndefined()
  })

  it('never holds the colour, normal or occlusion maps', () => {
    for (const slot of ['map', 'normalMap', 'aoMap']) expect(slotWaits({}, slot)).toBeUndefined()
  })
})

describe('a cine camera’s rows', () => {
  const camera = (patch: Partial<ActorOf<'camera'>> = {}): ActorOf<'camera'> => {
    const made = createActor('camera')
    if (made.kind !== 'camera') throw new Error('a camera actor')
    return { ...made, ...patch }
  }
  const row = (fields: readonly { name: string }[], name: string) =>
    fields.find(field => field.name === name)

  it('show the field a focal length gives, greyed, and the shape its sensor keeps', () => {
    const lens = camera({ focalLength: 50, sensorWidth: 36, sensorHeight: 24 })
    const constrained = { ...lens, constrainAspectRatio: true }

    expect(row(cameraFields(lens), 'fov')).toMatchObject({
      value: 26.99,
      blocked: 'details.needs.say.lensFov',
    })
    expect(row(cameraFields(constrained), 'aspectRatio')).toMatchObject({
      value: 1.5,
      blocked: 'details.needs.say.lensShape',
    })
    // No focal length: the field is set by hand, as before.
    expect(row(cameraFields(camera({ fov: 70 })), 'fov')).toMatchObject({ value: 70 })
    expect(row(cameraFields(camera({ fov: 70 })), 'fov')).not.toHaveProperty('blocked')
  })

  it('leave the focal length empty until one is given, its reset taking it off', () => {
    expect(row(cameraLensFields(camera()), 'focalLength')).toMatchObject({
      optional: true,
      unset: true,
    })
    expect(row(cameraLensFields(camera({ focalLength: 85 })), 'focalLength')).toMatchObject({
      value: 85,
    })
  })

  it('name the sensor by its preset, a size of its own as custom', () => {
    expect(row(cameraLensFields(camera()), 'sensorPreset')).toMatchObject({ value: 'digitalFilm' })
    expect(
      row(cameraLensFields(camera({ sensorWidth: 30, sensorHeight: 20 })), 'sensorPreset'),
    ).toMatchObject({ value: 'custom' })
  })

  it('write a preset as the sensor’s two sizes, the focal length kept, custom as nothing', () => {
    expect(cameraLensPatch({ sensorPreset: 'fullFrame', aperture: 2 })).toEqual({
      sensorWidth: 36,
      sensorHeight: 24,
      aperture: 2,
    })
    expect(cameraLensPatch({ sensorPreset: 'custom' })).toEqual({})
  })

  it('grey what waits on a lens or a focus, saying which to choose', () => {
    const blocked = (actor: ActorOf<'camera'>) =>
      [...cameraLensFields(actor), ...cameraFocusFields(actor)].flatMap(field =>
        field.blocked ? [[field.name, field.blocked]] : [],
      )

    expect(Object.fromEntries(blocked(camera()))).toEqual({
      sensorPreset: 'details.needs.say.sensorUnused',
      sensorWidth: 'details.needs.say.sensorUnused',
      sensorHeight: 'details.needs.say.sensorUnused',
      aperture: 'details.needs.say.focusFirst',
      bladeCount: 'details.needs.say.focusFirst',
      focusDistance: 'details.needs.say.focusManual',
      focusSmoothing: 'details.needs.say.focusFirst',
    })
    expect(blocked(camera({ focusMethod: 'manual' }))).toEqual([])
    expect(Object.fromEntries(blocked(camera({ focusMethod: 'tracking' })))).toEqual({
      focusDistance: 'details.needs.say.focusManual',
    })
  })
})
