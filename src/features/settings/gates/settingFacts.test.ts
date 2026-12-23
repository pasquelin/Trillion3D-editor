import { describe, expect, it } from 'vitest'
import type { EngineSchema } from '@/engine/engineSchema'
import type { KernelReading } from '@/runtime/bloomKernel'
import type { StagedSetting } from '@/stores/settingsDraft'
import { NO_CONTENT } from './sceneContent'
import { gateKey, gateReasons } from './gate'
import { settingFacts, type FactSources } from './settingFacts'
import { GATES } from './tables'

/** What this file's cases read of a schema: three groups' worth of settings and their levels. */
const SCHEMA = {
  families: [
    {
      name: 'shadows',
      member: 'shadows',
      group: 'shadows',
      fields: {
        shadowQuality: { type: 'integer', default: 5 },
        shadowOther: { type: 'number', default: 1 },
      },
    },
    {
      name: 'indirectLight',
      member: 'indirectLight',
      group: 'indirectLight',
      fields: { viewProbes: { type: 'string', enum: ['off', 'ultra'], default: 'ultra' } },
    },
  ],
  world: {
    bounce: { type: 'boolean', default: true },
    temporalAntialiasing: {
      anyOf: [{ type: 'string', enum: ['off', 'low', 'max'] }, { type: 'boolean' }],
      default: 'max',
    },
    preload: { type: 'boolean', default: false },
  },
  quality: {
    presets: ['auto', 'smooth', 'max'],
    groups: ['shadows', 'indirectLight', 'edgeSmoothing'],
    levels: ['preset', 'smooth', 'max'],
    resolutionModes: ['native'],
    levelWrites: {
      shadows: { smooth: { shadowQuality: 0 }, max: {} },
      indirectLight: { smooth: { bounce: false, viewProbes: 'off' }, max: {} },
      edgeSmoothing: { smooth: { antialiasing: 'low' }, max: {} },
    },
  },
  compiler: { properties: { partitionScheme: { type: 'string', default: 'hashSet' } } },
  objects: { physicsWorld: { step: { type: 'number', default: 0.01 } } },
  sky: {
    atmosphere: {},
    sun: {
      castCloudShadows: { type: 'boolean', default: false },
      // The level's default, as the engine's sky schema publishes it.
      shadowsClouds: { type: 'boolean', default: true },
    },
    skyLight: {},
    heightFog: {},
    clouds: {},
  },
} as unknown as EngineSchema // only the parts these facts read

const facts = (sources: Partial<FactSources> = {}) =>
  settingFacts(SCHEMA, {
    project: null,
    level: null,
    staged: {},
    hardwareGroups: null,
    lines: {},
    editor: {},
    ...sources,
  })

const draft = (value: unknown): StagedSetting => ({
  section: 'x',
  value,
  target: { action: 'x', input: {}, field: ['values'] },
})

const project = (engine: object, compiler?: object) =>
  ({ engine, compiler }) as unknown as FactSources['project'] // only the parts the facts read
const level = (settings: object) => ({ settings }) as unknown as FactSources['level'] // same

describe('the value a setting holds in effect', () => {
  it('is its default when nothing sets it', () => {
    expect(facts().setting('shadowQuality')).toBe(5)
  })

  it('takes the project, and the level over the project', () => {
    const inProject = project({ values: { shadowQuality: 2 } })
    expect(facts({ project: inProject }).setting('shadowQuality')).toBe(2)
    expect(
      facts({
        project: inProject,
        level: level({ engine: { values: { shadowQuality: 3 } } }),
      }).setting('shadowQuality'),
    ).toBe(3)
  })

  it('takes what is staged in the window, without waiting for Apply', () => {
    const stored = project({ values: { shadowQuality: 2 } })
    expect(
      facts({ project: stored, staged: { 'engine.project.shadowQuality': draft(1) } }).setting(
        'shadowQuality',
      ),
    ).toBe(1)
  })

  it('goes back to the default when the restore is staged', () => {
    const stored = project({ values: { shadowQuality: 2 } })
    expect(
      facts({ project: stored, staged: { 'engine.project.shadowQuality': draft(null) } }).setting(
        'shadowQuality',
      ),
    ).toBe(5)
  })

  it('keeps a level value under a project draft: the level still wins', () => {
    expect(
      facts({
        level: level({ engine: { values: { shadowQuality: 3 } } }),
        staged: { 'engine.project.shadowQuality': draft(1) },
      }).setting('shadowQuality'),
    ).toBe(3)
  })

  it('takes what the quality preset writes, under anything the project sets', () => {
    const smooth = project({ quality: { preset: 'smooth' } })
    expect(facts({ project: smooth }).setting('shadowQuality')).toBe(0)
    expect(facts({ project: smooth }).setting('bounce')).toBe(false)
    expect(facts({ project: smooth }).setting('viewProbes')).toBe('off')
    expect(
      facts({
        project: project({ quality: { preset: 'smooth' }, values: { shadowQuality: 4 } }),
      }).setting('shadowQuality'),
    ).toBe(4)
  })

  it('reads a world option under the name its preset writes it', () => {
    expect(
      facts({ project: project({ quality: { preset: 'smooth' } }) }).setting(
        'temporalAntialiasing',
      ),
    ).toBe('low')
    expect(
      facts({
        project: project({
          quality: { preset: 'smooth' },
          values: { temporalAntialiasing: 'off' },
        }),
      }).setting('temporalAntialiasing'),
    ).toBe('off')
  })

  it('reads the anti-aliasing’s two switch values as the levels they stand for', () => {
    const asked = (temporalAntialiasing: boolean) =>
      facts({ project: project({ values: { temporalAntialiasing } }) }).setting(
        'temporalAntialiasing',
      )
    expect(asked(false)).toBe('off')
    expect(asked(true)).toBe('max')
  })

  it('lets a group on a level of its own win over the project, as it is written after it', () => {
    const own = project({
      quality: { groups: { shadows: 'smooth' } },
      values: { shadowQuality: 4 },
    })
    expect(facts({ project: own }).setting('shadowQuality')).toBe(0)
    // Max lists nothing for it: the level writes the setting's default, over the project's value.
    const top = project({ quality: { groups: { shadows: 'max' } }, values: { shadowQuality: 4 } })
    expect(facts({ project: top }).setting('shadowQuality')).toBe(5)
  })

  it('names what a group on a named level writes, and nothing while it follows the preset', () => {
    const own = project({ quality: { groups: { shadows: 'smooth', edgeSmoothing: 'max' } } })
    // The registry's name for the anti-aliasing is the world's `temporalAntialiasing`; a level that
    // lists nothing (`max`) still writes the default of what the others list.
    expect([...facts({ project: own }).levelWritten].sort()).toEqual([
      'shadowQuality',
      'temporalAntialiasing',
    ])
    const following = project({ quality: { preset: 'smooth', groups: { shadows: 'preset' } } })
    expect(facts({ project: following }).levelWritten.size).toBe(0)
    expect(facts().levelWritten.size).toBe(0)
  })

  it('leaves alone a setting no level of the group lists', () => {
    const own = project({ quality: { groups: { shadows: 'smooth' } }, values: { shadowOther: 9 } })
    expect(facts({ project: own }).setting('shadowOther')).toBe(9)
  })

  it('reads a group following the preset as the preset', () => {
    const following = project({ quality: { preset: 'smooth', groups: { shadows: 'preset' } } })
    expect(facts({ project: following }).setting('shadowQuality')).toBe(0)
  })

  it('takes a staged preset and a staged group level at once', () => {
    expect(
      facts({ staged: { 'quality.project.preset': draft('smooth') } }).setting('shadowQuality'),
    ).toBe(0)
    expect(
      facts({
        level: level({}),
        staged: { 'quality.level.group.shadows': draft('smooth') },
      }).setting('shadowQuality'),
    ).toBe(0)
  })

  it('reads the automatic preset as the benchmark gave it, the top level with none known', () => {
    const auto = project({ quality: { preset: 'auto' } })
    expect(facts({ project: auto }).setting('shadowQuality')).toBe(5)
    expect(
      facts({ project: auto, hardwareGroups: { shadows: 'smooth' } }).setting('shadowQuality'),
    ).toBe(0)
    // No preset is the automatic one.
    expect(facts({ hardwareGroups: { shadows: 'smooth' } }).setting('shadowQuality')).toBe(0)
  })
})

describe('the facts outside the engine settings', () => {
  const sky = {
    atmosphere: false,
    sun: { castCloudShadows: true },
    clouds: true,
    skyLight: true,
    heightFog: false,
  }

  it('reads the sky parts through the rule the engine is given them by', () => {
    const open = facts({ level: level({ sky }) })
    expect(open.skyHas('sun')).toBe(true)
    expect(open.skyHas('atmosphere')).toBe(false)
    // Clouds without air are taken off before the engine sees them (`skyAsDrawn`).
    expect(open.skyHas('clouds')).toBe(false)
  })

  it('reads a field of a sky part, its default where the part holds none', () => {
    const open = facts({ level: level({ sky }) })
    expect(open.skyField('sun', 'castCloudShadows')).toBe(true)
    const plain = facts({ level: level({ sky: { sun: true } }) })
    expect(plain.skyField('sun', 'castCloudShadows')).toBe(false)
    // The level's sun turns these on over the light's own default (`sunPart.ts`, `LEVEL_FIELDS`).
    expect(plain.skyField('sun', 'shadowsClouds')).toBe(true)
  })

  it('reads a part it does not hold as holding nothing', () => {
    expect(facts({ level: level({ sky }) }).skyField('atmosphere', 'inMainView')).toBeUndefined()
  })

  it('knows when no level is open, so nothing is said of a scene that is not there', () => {
    expect(facts().hasLevel).toBe(false)
    expect(facts({ level: level({}) }).hasLevel).toBe(true)
  })

  it('reads the compiler and the physics, staged first, then stored, then the default', () => {
    expect(facts().compiler('partitionScheme')).toBe('hashSet')
    const stored = project({}, { partitionScheme: 'spatialHash' })
    expect(facts({ project: stored }).compiler('partitionScheme')).toBe('spatialHash')
    expect(
      facts({ project: stored, staged: { 'compiler.partitionScheme': draft('hashSet') } }).compiler(
        'partitionScheme',
      ),
    ).toBe('hashSet')
    expect(facts().physics('step')).toBe(0.01)
    expect(facts({ staged: { 'physics.project.step': draft(0.02) } }).physics('step')).toBe(0.02)
  })

  it('reads the lights of the air: the level’s sun, and the directional lamps of the scene', () => {
    const lamp = (engine: object, more: object = {}) => ({
      kind: 'light',
      light: 'directional',
      visible: true,
      castShadow: true,
      engine: { light: engine },
      ...more,
    })
    const lights = (sky: object, actors: readonly object[]) =>
      facts({
        level: { settings: { sky }, actors } as unknown as FactSources['level'], // what is read
      }).airLights
    // No sun, one lamp: a new project's level.
    const [only, ...none] = lights({ sun: false }, [lamp({ castCloudShadows: true })])
    expect(none).toEqual([])
    expect(only?.('castCloudShadows')).toBe(true)
    expect(only?.('shadowsAir')).toBeUndefined()
    expect(only?.('castShadow')).toBe(true)
    expect(only?.('cloudShadowStrength')).toBe(1)
    // The sun counts, by its own defaults.
    const [sun] = lights({ sun: true }, [])
    expect(sun?.('shadowsClouds')).toBe(true)
    // What cannot light the air does not count.
    expect(lights({ sun: false }, [lamp({ atmosphereSun: false })])).toEqual([])
    expect(lights({ sun: false }, [lamp({}, { light: 'point' })])).toEqual([])
    expect(lights({ sun: false }, [lamp({}, { visible: false })])).toEqual([])
    expect(lights({ sun: false }, [{ kind: 'mesh' }])).toEqual([])
  })

  it('reads the post-process of the level', () => {
    const open = facts({ level: level({ post: { vignette: 0 } }) })
    expect(open.post('vignette')).toBe(0)
    // Unset, the engine's own: an automatic exposure, and a bloom by its Gaussian method.
    expect(open.post('exposure')).toBe('auto')
    expect(open.post('bloom.method')).toBe('gaussian')
    // The engine refuses a convolution without its kernel: the Gaussian blurs are what is drawn.
    const bloom = { method: 'convolution' }
    const bare = level({ post: { bloom } })
    expect(facts({ level: bare }).post('bloom.method')).toBe('gaussian')
    const drawn = (kernel: KernelReading) => facts({ level: bare, kernel }).post('bloom.method')
    expect(drawn('read')).toBe('convolution')
    expect(drawn('failed')).toBe('gaussian')
    // While it is read, no method's settings are greyed.
    expect(drawn('reading')).toBeNull()
    const greyed = (kernel: KernelReading) => {
      const reasons = gateReasons(GATES, facts({ level: bare, kernel }))
      return ['bloomCross', 'bloomKeptKernel'].filter(name =>
        reasons.has(gateKey('settings', name)),
      )
    }
    expect(greyed('reading')).toEqual([])
    expect(greyed('read')).toEqual(['bloomCross'])
    expect(greyed('failed')).toEqual(['bloomKeptKernel'])
    expect(
      facts({ level: level({ post: { bloom: { method: 'fft' } } }) }).post('bloom.method'),
    ).toBe('fft')
  })

  it('reads the frame budget’s switch of the resolution, staged first', () => {
    expect(facts().dynamicResolution).toBe(false)
    expect(
      facts({ project: project({ quality: { resolution: { mode: 'native', dynamic: true } } }) })
        .dynamicResolution,
    ).toBe(true)
  })

  it('hands back the window’s lines and the editor’s facts it was given', () => {
    const open = facts({ lines: { 'debug.stats': true }, editor: { surfaceSnapArmed: true } })
    expect(open.line('debug.stats')).toBe(true)
    expect(open.editor('surfaceSnapArmed')).toBe(true)
    expect(open.editor('hasSelection')).toBe(false)
  })

  it('hands back what the scene holds, none while it was told nothing', () => {
    expect(facts({ level: level({}) }).scene('lightPattern')).toBe(false)
    const content = { ...NO_CONTENT, lightPattern: true }
    const held = facts({ level: level({}), content })
    expect(held.scene('lightPattern')).toBe(true)
    expect(held.scene('firstPersonBody')).toBe(false)
  })
})
