import { describe, expect, it } from 'vitest'
import type { EngineSchema } from '@/engine/engineSchema'
import type { JsonValue, Sky, SkyPartName } from '@/model/level'
import schemaJson from '../../../public/engine/schema.json'
import { worldFacts } from './engineWorld'
import { skyLayout, SKY_GROUPS } from './skyRows'

// The generated file, read as the editor fetches it.
const schema = schemaJson as unknown as EngineSchema

/** The rows that act, the ones that wait on something left aside. */
const shown = (
  part: SkyPartName,
  values: Record<string, unknown> = {},
  settings: Record<string, unknown> = {},
  sky: Sky = { [part]: values },
) => {
  const layout = skyLayout(schema, part, sky, worldFacts(schema, settings, sky))
  return [...Object.keys(layout.rows), ...layout.groups.flatMap(g => Object.keys(g.fields))].filter(
    name => !layout.blocked[name],
  )
}
/** Every row drawn, greyed or not. */
const drawn = (part: SkyPartName, values: Record<string, unknown> = {}, sky?: Sky) => {
  const seen = sky ?? { [part]: values }
  const layout = skyLayout(schema, part, seen, worldFacts(schema, {}, seen))
  return [...Object.keys(layout.rows), ...layout.groups.flatMap(g => Object.keys(g.fields))]
}
/** What one row waits on. */
const waits = (
  part: SkyPartName,
  name: string,
  values: Record<string, unknown> = {},
  settings: Record<string, unknown> = {},
  sky: Sky = { [part]: values },
) => skyLayout(schema, part, sky, worldFacts(schema, settings, sky)).blocked[name]

const PARTS: SkyPartName[] = ['atmosphere', 'sun', 'skyLight', 'heightFog', 'clouds']

describe('a sky part’s rows', () => {
  it('draw every field the engine reads, once', () => {
    const sky: Sky = { atmosphere: true, sun: true, skyLight: true, heightFog: true, clouds: true }
    for (const part of PARTS) {
      const layout = skyLayout(schema, part, sky, worldFacts(schema, {}, sky))
      const drawn = [
        ...Object.keys(layout.rows),
        ...layout.groups.flatMap(g => Object.keys(g.fields)),
      ]
      expect(new Set(drawn).size, part).toBe(drawn.length)
    }
  })

  it('draw the engine’s own groups of fields: the ozone layer, the fog’s sun glow and sky light', () => {
    expect(drawn('atmosphere')).toContain('ozoneLayer')
    expect(drawn('heightFog')).toContain('directional')
    expect(drawn('heightFog')).toContain('skyLightScattering')
    // The fog's sky light reads the sky light's capture, where the run lets the fog read it.
    const lit: Sky = { heightFog: {}, skyLight: {} }
    const reads = { fogReadsSkyLight: true }
    expect(waits('heightFog', 'skyLightScattering', {}, reads, lit)).toBeUndefined()
    expect(waits('heightFog', 'skyLightScattering', {}, {}, lit)).toBeDefined()
    const unlit: Sky = { ...lit, skyLight: false }
    expect(waits('heightFog', 'skyLightScattering', {}, reads, unlit)).toBeDefined()
    expect(waits('atmosphere', 'ozoneLayer', { ozoneAbsorption: [0, 0, 0] })).toBeDefined()
    expect(waits('atmosphere', 'ozoneLayer')).toBeUndefined()
  })

  it('draw a field a newer engine adds, in the first rows', () => {
    const grown: EngineSchema = {
      ...schema,
      sky: { ...schema.sky, sun: { ...schema.sky.sun, glowNew: { type: 'number' } } },
    }
    const sky: Sky = { sun: true }
    expect(Object.keys(skyLayout(grown, 'sun', sky, worldFacts(grown, {}, sky)).rows)).toContain(
      'glowNew',
    )
  })

  it('never draw the clouds’ own planet: an atmosphere gives it, and they need one', () => {
    expect(drawn('clouds', {}, { atmosphere: {}, clouds: {} })).not.toContain('planetRadiusKm')
  })

  it('reach a setting through its own switch', () => {
    expect(shown('sun', { useTemperature: false })).not.toContain('temperatureKelvin')
    expect(shown('sun', { useTemperature: true })).toContain('temperatureKelvin')
    expect(shown('sun', { shaftBloom: false })).not.toContain('shaftBloomScale')
    expect(shown('sun', { shaftBloom: true })).toContain('shaftBloomScale')
    expect(shown('skyLight', { lowerHemisphereIsSolidColor: false })).not.toContain(
      'lowerHemisphereColor',
    )
    expect(shown('skyLight', { lowerHemisphereIsSolidColor: true })).toContain(
      'lowerHemisphereColor',
    )
  })

  it('read a switch left alone as the engine does, where its schema says otherwise', () => {
    // `sunPart.ts`: the level turns the occlusion shafts on; the schema carries the light's own off.
    expect(shown('sun')).toContain('shaftOcclusionDarkness')
    expect(shown('sun', { shaftOcclusion: false })).not.toContain('shaftOcclusionDarkness')
  })

  it('look at the other parts of the sky', () => {
    const noClouds: Sky = { sun: {}, clouds: false }
    const clouds: Sky = { sun: {}, clouds: {} }
    expect(shown('sun', {}, {}, noClouds)).not.toContain('castCloudShadows')
    expect(shown('sun', {}, {}, clouds)).toContain('castCloudShadows')
  })

  it('look at the project’s switches', () => {
    expect(
      shown('sun', { distanceFieldShadows: true }, { shadowVirtualEnable: true }),
    ).not.toContain('distanceFieldShadowDistance')
    expect(shown('sun', { distanceFieldShadows: true }, { shadowVirtualEnable: false })).toContain(
      'distanceFieldShadowDistance',
    )
  })

  it('read one number of a list, and compare', () => {
    const storm = { stormAmount: 1 }
    expect(shown('clouds', { stormAmount: 0 })).not.toContain('lightningColor')
    expect(shown('clouds', storm)).not.toContain('lightningColor')
    expect(shown('clouds', { ...storm, lightningMasks: [0.2, 5, 0.5, 1] })).toContain(
      'lightningColor',
    )
    expect(shown('clouds', { ...storm, lightningMasks: [0.2, 0, 0.5, 1] })).not.toContain(
      'lightningColor',
    )
  })

  it('keep a group in sight while its rows wait', () => {
    const layout = (values: Record<string, JsonValue>) =>
      skyLayout(schema, 'clouds', { clouds: values }, worldFacts(schema)).groups.map(g => g.id)
    expect(layout({ stormAmount: 0 })).toContain('storm')
    expect(layout({ stormAmount: 1 })).toContain('storm')
  })

  it('leave a group out once all its rows mean nothing', () => {
    const groups = skyLayout(
      schema,
      'skyLight',
      { skyLight: { sourceType: 'capturedScene' } },
      worldFacts(schema),
    ).groups.flatMap(g => Object.keys(g.fields))
    expect(groups).not.toContain('sourceCubemapAngle')
  })

  it('answer the same object for the same rows, which a memoised form keeps', () => {
    const one = skyLayout(schema, 'sun', { sun: { intensity: 1 } }, worldFacts(schema))
    const other = skyLayout(schema, 'sun', { sun: { intensity: 2 } }, worldFacts(schema))
    expect(other).toBe(one)
  })

  it('name each group', () => {
    expect(SKY_GROUPS.length).toBeGreaterThan(5)
  })
})

describe('a sky part’s row that waits, greyed and saying what to do', () => {
  it('names its own switch', () => {
    expect(drawn('sun')).toContain('temperatureKelvin')
    expect(waits('sun', 'temperatureKelvin', { useTemperature: false })).toEqual({
      turn: 'on',
      names: [{ field: 'useTemperature', scope: 'sky.sun' }],
    })
    expect(waits('sun', 'temperatureKelvin', { useTemperature: true })).toBeUndefined()
  })

  it('names another part of the sky, the one it depends on first', () => {
    expect(waits('sun', 'sunDiskTint', {}, {}, { sun: {}, atmosphere: false })).toEqual({
      parts: ['atmosphere'],
    })
    expect(
      waits(
        'sun',
        'cloudScatteredLuminanceScale',
        {},
        {},
        {
          sun: {},
          atmosphere: false,
          clouds: {},
        },
      ),
    ).toEqual({ parts: ['atmosphere'] })
    expect(
      waits(
        'sun',
        'cloudScatteredLuminanceScale',
        {},
        {},
        { sun: {}, atmosphere: {}, clouds: false },
      ),
    ).toEqual({ parts: ['clouds'] })
    expect(
      waits('sun', 'shaftOcclusion', {}, {}, { sun: {}, atmosphere: false, heightFog: false }),
    ).toEqual({ parts: ['atmosphere', 'heightFog'] })
  })

  it('names an engine setting, turned on or off', () => {
    expect(waits('atmosphere', 'holdout', {}, { propagateAlpha: false })).toEqual({
      turn: 'on',
      names: [{ setting: 'propagateAlpha' }],
    })
    expect(waits('sun', 'distanceFieldShadowDistance', {}, { shadowVirtualEnable: true })).toEqual({
      turn: 'off',
      names: [{ setting: 'shadowVirtualEnable' }],
    })
  })

  it('names any one of several switches where each would do', () => {
    expect(waits('clouds', 'albedo', { inMainView: false, inSkyCapture: false })).toEqual({
      turn: 'on',
      names: [
        { field: 'inMainView', scope: 'sky.clouds' },
        { field: 'inSkyCapture', scope: 'sky.clouds' },
      ],
    })
  })

  it('asks to raise a number at 0, and names one number of a list by its index', () => {
    expect(waits('clouds', 'stormAlbedo', { stormAmount: 0 })).toEqual({
      turn: 'raise',
      names: [{ field: 'stormAmount', scope: 'sky.clouds' }],
      past: 0,
    })
    expect(
      waits('clouds', 'lightningColor', { stormAmount: 1, lightningMasks: [0.2, 0, 0.5, 1] }),
    ).toEqual({
      turn: 'raise',
      names: [{ field: 'lightningMasks', scope: 'sky.clouds', index: 1 }],
      past: 0,
    })
    expect(
      waits('clouds', 'lightningColor', { stormAmount: 1, lightningMasks: [1, 5, 0.5, 1] }),
    ).toEqual({
      turn: 'lower',
      names: [{ field: 'lightningMasks', scope: 'sky.clouds', index: 0 }],
      past: 1,
    })
  })

  it('takes a mode away from the choice it holds', () => {
    expect(waits('skyLight', 'castShadows', { mobility: 'stationary' })).toEqual({
      turn: 'away',
      names: [{ field: 'mobility', scope: 'sky.skyLight' }],
      from: 'stationary',
    })
  })

  it('never names what no row sets', () => {
    expect(
      waits('skyLight', 'intensity', {
        sourceType: 'specifiedCubemap',
        realTimeCapture: false,
      }),
    ).toEqual({
      turn: 'change',
      names: [
        { field: 'sourceType', scope: 'sky.skyLight' },
        { field: 'realTimeCapture', scope: 'sky.skyLight' },
      ],
    })
  })

  it('names another part’s row, and whose it is', () => {
    expect(
      waits(
        'heightFog',
        'inSkyCapture',
        {},
        {},
        {
          heightFog: {},
          skyLight: { realTimeCapture: false, mobility: 'movable' },
        },
      ),
    ).toEqual({
      turn: 'on',
      names: [{ field: 'realTimeCapture', scope: 'sky.skyLight', part: 'skyLight' }],
    })
  })

  it('opens with a way out that is not itself greyed', () => {
    expect(
      waits('sun', 'cloudShadowStrength', {}, {}, { sun: {}, atmosphere: {}, clouds: false }),
    ).toEqual({ parts: ['clouds'] })
  })
})

describe('a sky part’s row that means nothing in this state', () => {
  it('stays out: a cubemap’s turn on a captured scene, a capture’s limits on a cubemap', () => {
    expect(drawn('skyLight', { sourceType: 'capturedScene' })).not.toContain('sourceCubemapAngle')
    expect(drawn('skyLight', { sourceType: 'specifiedCubemap' })).not.toContain(
      'skyDistanceThreshold',
    )
    expect(drawn('skyLight', { sourceType: 'specifiedCubemap' })).not.toContain(
      'captureEmissiveOnly',
    )
    expect(drawn('skyLight', { sourceType: 'capturedScene' })).toContain('skyDistanceThreshold')
  })

  it('stays out where only what no row sets would free it: a fog’s volume', () => {
    expect(drawn('sun', {}, { sun: {}, heightFog: {} })).not.toContain('fogScattering')
    expect(drawn('sun', {}, { sun: {}, heightFog: { volumetric: {} } })).toContain('fogScattering')
    expect(drawn('skyLight', {}, { skyLight: {}, heightFog: {} })).not.toContain(
      'castVolumetricShadow',
    )
  })
})
