// @vitest-environment jsdom
// The settings' registry comes with these tables, and it reads the page's address.
import { describe, expect, it } from 'vitest'
import type { EngineSchema } from '@/engine/engineSchema'
import { TRANSLATIONS } from '@/i18n'
import type { Level } from '@/model/level'
import { isRecord } from '@shared/guards'
import schemaText from '../../../../../public/engine/schema.json?raw'
import { gateKey, gateReasons, reasonIn } from '../gate'
import { settingFacts, type FactSources } from '../settingFacts'
import { GATES } from '.'

const schema: EngineSchema = JSON.parse(schemaText)

/** The level a new project opens on: no sun, a lamp, no clouds. */
const newLevel = {
  settings: {
    sky: {
      atmosphere: true,
      sun: false,
      skyLight: { intensity: 1 },
      heightFog: false,
      clouds: false,
    },
    engine: { values: { ambientOcclusion: false } },
    post: { exposure: 1, toneMapping: 'filmic', vignette: 0, bloom: { intensity: 0 } },
  },
  actors: [{ kind: 'light', light: 'directional', visible: true, castShadow: true }],
} as unknown as Level // only what the facts read

const reasonsWith = (sources: Partial<FactSources> = {}) =>
  gateReasons(
    GATES,
    settingFacts(schema, {
      project: null,
      level: newLevel,
      staged: {},
      hardwareGroups: null,
      lines: {},
      editor: {},
      ...sources,
    }),
  )

const project = (engine: object) => ({ engine }) as unknown as FactSources['project'] // what is read
const reasonOf = (reasons: ReadonlyMap<string, string>, name: string) =>
  reasons.get(gateKey('settings', name))
const greyedIn = (reasons: ReadonlyMap<string, string>, family: string) =>
  Object.keys(schema.families.find(one => one.name === family)?.fields ?? {}).filter(name =>
    reasons.has(gateKey('settings', name)),
  )

describe('what the audit counted, on a new project', () => {
  const reasons = reasonsWith()

  it.each([
    ['hairStrands', 107],
    ['sampledLights', 88],
    ['pathTracing', 65],
  ])('leaves the family %s greyed, its master being off', (family, count) => {
    expect(greyedIn(reasons, family)).toHaveLength(count)
  })

  it('greys the ambient occlusion while the dynamic global illumination is on', () => {
    expect(greyedIn(reasons, 'ambientOcclusion').length).toBeGreaterThanOrEqual(46)
    expect(reasonOf(reasons, 'ambientOcclusionIntensity')).toBe(
      'engineFields.gates.image.aoBounceOff',
    )
    const off = reasonsWith({ project: project({ values: { bounce: false } }) })
    expect(reasonOf(off, 'ambientOcclusionIntensity')).not.toBe(
      'engineFields.gates.image.aoBounceOff',
    )
  })

  it('greys the clouds with the part off, and says which part', () => {
    expect(reasonOf(reasons, 'cloudsOn')).toBe('engineFields.gates.sky.cloudsPart')
    const noAir = reasonsWith({
      level: {
        ...newLevel,
        settings: { ...newLevel.settings, sky: { atmosphere: false, clouds: true } },
      },
    })
    expect(reasonOf(noAir, 'cloudsOn')).toBe('engineFields.gates.sky.atmospherePart')
  })

  it('leaves what a lamp can ask of the air to the lamp', () => {
    expect(reasonOf(reasons, 'cloudShadowMap')).not.toBe('engineFields.gates.sky.castCloudShadows')
    const withClouds = {
      ...newLevel,
      settings: {
        ...newLevel.settings,
        sky: { atmosphere: true, sun: false, skyLight: true, clouds: true },
      },
    }
    const dark = reasonsWith({ level: withClouds })
    expect(reasonOf(dark, 'cloudShadowMap')).toBe('engineFields.gates.sky.castCloudShadows')
    const lamp = {
      ...withClouds,
      actors: [
        {
          kind: 'light',
          light: 'directional',
          visible: true,
          castShadow: true,
          engine: { light: { castCloudShadows: true } },
        },
      ],
    } as unknown as Level // only what the facts read
    expect(reasonOf(reasonsWith({ level: lamp }), 'cloudShadowMap')).toBeUndefined()
  })

  it('greys the frame budget’s settings until the resolution is adaptive', () => {
    expect(greyedIn(reasons, 'dynamicResolution')).toHaveLength(11)
    const adaptive = reasonsWith({
      project: project({ quality: { resolution: { mode: 'native', dynamic: true } } }),
    })
    expect(greyedIn(adaptive, 'dynamicResolution').length).toBeLessThan(11)
  })
})

describe('the probes traced a share an image', () => {
  const SHARE = 'viewProbeAmortizedTracing'
  const PERIOD = 'viewProbeAmortizedTracingPeriod'
  const under = (values: object) => reasonsWith({ project: project({ values }) })
  const gate = reasonIn('indirectLight')

  it('offers the switch, and greys its period until it is on', () => {
    expect(reasonOf(under({}), SHARE)).toBeUndefined()
    expect(reasonOf(under({}), PERIOD)).toBe(gate('viewProbeAmortizedTracingOn'))
    expect(reasonOf(under({ [SHARE]: true }), PERIOD)).toBeUndefined()
  })

  it.each([
    [{ bounce: false }, 'bounceOn'],
    [{ finalGatherAlgorithm: 'reservoirs' }, 'finalGatherViewProbes'],
    [{ viewProbeExactMode: true }, 'viewProbeExactModeOff'],
    [{ viewProbeTemporal: false }, 'viewProbeTemporalOn'],
    [{ viewProbeClearHistoryEveryFrame: true }, 'viewProbeClearHistoryEveryFrameOff'],
    [{ viewProbeMaxFramesAccumulated: 1 }, 'viewProbeFramesHeldTwo'],
    [{ viewProbeMaxFramesAccumulated: 2, viewProbeUpdateSpeed: 4 }, 'viewProbeFramesHeldTwo'],
    [{ viewProbeGatherScale: 1.5 }, 'viewProbeGatherScaleUnder15'],
    [{ viewProbeGatherScale: 2, viewProbeQuality: 1.2 }, 'viewProbeGatherScaleUnder15'],
    [
      { viewProbeGatherScale: 2, viewProbes: 'cinematic', viewProbeTracingResolution: 8 },
      'viewProbeGatherScaleUnder15',
    ],
    [
      { viewProbeGatherScale: 2, viewProbes: 'cinematic', viewProbeQuality: 0.25 },
      'viewProbeGatherScaleUnder15',
    ],
  ])('greys both where every probe is traced at every image: %j', (values, why) => {
    const reasons = under({ [SHARE]: true, ...values })
    expect(reasonOf(reasons, SHARE)).toBe(gate(why))
    expect(reasonOf(reasons, PERIOD)).toBe(gate(why))
  })

  it.each([
    { viewProbeGatherScale: 2, viewProbeTracingResolution: 16 },
    { viewProbeGatherScale: 2, viewProbeQuality: 2 },
    { viewProbeGatherScale: 2, viewProbes: 'cinematic' },
    { viewProbeMaxFramesAccumulated: 2 },
    { viewProbeMaxFramesAccumulated: 5, viewProbeUpdateSpeed: 100 },
  ])('keeps them where the engine still traces a share: %j', values => {
    expect(reasonOf(under(values), SHARE)).toBeUndefined()
  })

  it('greys the history’s one-read check while the temporal anti-aliasing is off', () => {
    const name = 'temporalHistoryValidityBilinear'
    expect(reasonOf(under({}), name)).toBeUndefined()
    expect(reasonOf(under({ temporalAntialiasing: 'off' }), name)).toBe(
      'engineFields.gates.image.taaOn',
    )
  })
})

describe('what a quality preset writes', () => {
  const smooth = reasonsWith({ project: project({ quality: { preset: 'smooth' } }) })

  it('the lowest level cuts the shadows’ settings', () => {
    const cut = greyedIn(smooth, 'shadows').filter(
      name => reasonOf(smooth, name) === 'engineFields.gates.shadows.shadowQualityAbove0',
    )
    expect(cut.length).toBeGreaterThan(180)
  })

  it('the lowest level cuts the bounce, and what hangs from it', () => {
    expect(reasonOf(smooth, 'viewProbeQuality')).toMatch(/indirectLight/)
    expect(reasonOf(reasonsWith(), 'viewProbeQuality')).toBeUndefined()
  })

  it('wakes again when the group is given a level of its own', () => {
    const name = 'shadowGeometryLodBias'
    expect(reasonOf(smooth, name)).toBe('engineFields.gates.shadows.shadowQualityAbove0')
    const own = reasonsWith({
      project: project({ quality: { preset: 'smooth', groups: { shadows: 'max' } } }),
    })
    expect(reasonOf(own, name)).not.toBe('engineFields.gates.shadows.shadowQualityAbove0')
  })
})

describe('the sky’s facts while the project switches the sky off', () => {
  const skyOff = { modules: { sky: false } } as unknown as FactSources['project'] // what is read
  const factsWith = (sources: Partial<FactSources> = {}) =>
    settingFacts(schema, {
      project: null,
      level: newLevel,
      staged: {},
      hardwareGroups: null,
      lines: {},
      editor: {},
      ...sources,
    })

  // The level keeps its sky saved; the world draws none of it, and no lamp lights an air.
  it('holds no part, no part’s field and no lamp of the air', () => {
    const on = factsWith()
    const off = factsWith({ project: skyOff })

    expect(on.skyHas('atmosphere')).toBe(true)
    expect(on.airLights).toHaveLength(1)
    expect(off.skyHas('atmosphere')).toBe(false)
    expect(off.skyField('atmosphere', 'rayleighScattering')).toBeUndefined()
    expect(off.airLights).toEqual([])
  })

  // The clouds' own sentence names a part no surface shows then: the row says the module is off.
  it('greys a row waiting on the clouds saying the sky module is off, its own reason once on', () => {
    expect(reasonOf(reasonsWith(), 'textureMaxAnisotropy')).toBe(
      'engineFields.gates.viewDistance.cloudsPart',
    )
    expect(reasonOf(reasonsWith({ project: skyOff }), 'textureMaxAnisotropy')).toBe(
      'modules.off.skyRows',
    )
  })

  // A reason is shown by its key: one no bundle holds would be read as the key itself.
  it('says it with a sentence the French and the English bundles hold', () => {
    const reason = factsWith({ project: skyOff }).skyOffReason ?? ''
    const sentence = (bundle: unknown) =>
      reason.split('.').reduce<unknown>((at, part) => (isRecord(at) ? at[part] : undefined), bundle)

    expect(sentence(TRANSLATIONS.fr)).toEqual(expect.stringContaining('Ciel'))
    expect(sentence(TRANSLATIONS.en)).toEqual(expect.stringContaining('Sky'))
  })
})
