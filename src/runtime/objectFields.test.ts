import { afterEach, describe, expect, it, vi } from 'vitest'
import { createActor, meshActor } from '@/model/factory'
import { LightType, MATERIAL_KINDS, type Actor } from '@/model/level'
import { NO_ASSETS } from '@/testing/assets-fixtures'
import { fieldsByName } from '@/engine/loadEngine'
import { testEngine } from '@/testing/engine-fixtures'
import { ownOf } from './actors'
import { applyValues, buildActor } from './build'
import {
  applyLightFields,
  applyMaterialFields,
  checkedParameters,
  fieldOf,
  writeObjectFields,
  writePassFields,
} from './objectFields'

const standard = () => testEngine.material.meshStandard({})

describe('fields written by their names, through the engine', () => {
  it('writes a field the engine reads but only declares on a material', () => {
    const material = standard()
    const refused = applyMaterialFields(
      material,
      { translucentDirectionalLightShadowQuality: 0.7, roughness: 0.2 },
      {},
    )
    expect(refused).toEqual([])
    expect(material.roughness).toBe(0.2)
    expect(Reflect.get(material, 'translucentDirectionalLightShadowQuality')).toBe(0.7)
  })

  it('sets a colour in place from its text', () => {
    const light = testEngine.light.point()
    const color = light.color
    expect(writeObjectFields(light, { color: '#ff0000' })).toEqual([])
    expect(light.color).toBe(color)
    expect([color.r, color.g, color.b]).toEqual([1, 0, 0])
  })

  it('says each refused name and value, writes nothing of them, and the rest', () => {
    const material = standard()
    const refused = applyMaterialFields(
      material,
      { nothing: 1, roughness: 'rough', metalness: 1 },
      {},
    )
    expect(refused).toHaveLength(2)
    expect(refused[0]).toMatch(/^nothing: /)
    expect(refused[1]).toMatch(/^roughness: /)
    expect(material.metalness).toBe(1)
  })

  it('leaves a field given null as it is', () => {
    const material = standard()
    const before = material.roughness
    expect(applyMaterialFields(material, { roughness: null }, {})).toEqual([])
    expect(material.roughness).toBe(before)
  })

  it("narrows a spot's cone, its outer angle written before its inner one", () => {
    const light = testEngine.light.spot()
    const degrees = Math.PI / 180
    const cone = (outer: number, inner: number) =>
      applyLightFields(light, 'spot', {
        outerConeAngle: outer * degrees,
        innerConeAngle: inner * degrees,
      })
    expect(cone(60, 50)).toEqual([])
    expect(cone(30, 18)).toEqual([])
    expect(light.outerConeAngle / degrees).toBeCloseTo(30)
    expect(light.innerConeAngle / degrees).toBeCloseTo(18)
  })

  it('never hands a light a pair the engine refuses (drawableFields)', () => {
    const light = testEngine.light.point()
    light.radius = 0
    expect(applyLightFields(light, 'point', { intensityUnits: 'nits' })).toEqual([])
    expect(light.intensityUnits).toBe('unitless')
  })
})

describe('the fields a fresh actor writes', () => {
  const box = createActor('mesh', { shape: 'box' })
  const fresh = [
    ...LightType.options.map(light => createActor('light', { light })),
    ...MATERIAL_KINDS.map(kind =>
      box.kind === 'mesh' ? { ...box, name: kind, material: { ...box.material, kind } } : box,
    ),
  ]

  afterEach(() => vi.restoreAllMocks())

  it.each(fresh.map(actor => [actor.name, actor]))(
    'are all taken by the engine: %s',
    (_, actor) => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
      const object = buildActor(testEngine, actor, NO_ASSETS, { editor: true })
      applyValues(object, actor, ownOf(object))
      expect(warn.mock.calls).toEqual([])
    },
  )

  it("writes a light actor's engine fields over its values", () => {
    const actor = createActor('light', { light: 'point' })
    const lit = { ...actor, engine: { light: { intensity: 5 } } }
    const object = buildActor(testEngine, lit, NO_ASSETS, { editor: true })
    expect(Reflect.get(object, 'intensity')).toBe(5)
  })

  // The engine's constructor takes what its checks refuse: a light is made with its defaults.
  it('never holds a value of a light the engine refuses, its default kept', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const spot = { ...createActor('light', { light: 'spot' }), angle: -10 }
    const object = buildActor(testEngine, spot, NO_ASSETS, { editor: true })
    const made = testEngine.light.spot()
    expect(Reflect.get(object, 'outerConeAngle')).toBe(made.outerConeAngle)
    expect(warn.mock.calls.join(' ')).toMatch(/outerConeAngle/)
  })

  // Its matter is held from its creation alone, which the engine's constructor does not check.
  it('never makes a material of a matter the engine refuses, and says it', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const crate = createActor('mesh', { shape: 'box' })
    const odd = { ...crate, engine: { material: { physics: 'nope', density: 300 } } }
    const own = ownOf(buildActor(testEngine, odd, NO_ASSETS, { editor: true }))
    expect(own?.physics).toBeUndefined()
    expect(own?.density).toBe(300)
    expect(warn.mock.calls.join(' ')).toMatch(/physics: /)
  })

  // A build and an edit end alike: the actor's own value under a refused field, else the engine's.
  it('gives a refused light field the same value on a build as on an edit', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const lamp = createActor('light', { light: 'rectArea' })
    const engineDefault = testEngine.light.rectArea().width
    const wide = { ...lamp, engine: { light: { width: 2, intensity: 'bright' } } }
    const wrong = { ...lamp, engine: { light: { width: -1, intensity: 'bright' } } }
    const built = buildActor(testEngine, wrong, NO_ASSETS, { editor: true })
    const edited = buildActor(testEngine, wide, NO_ASSETS, { editor: true })
    applyValues(edited, wrong, null)
    for (const object of [built, edited]) {
      expect(Reflect.get(object, 'width')).toBe(engineDefault)
      expect(Reflect.get(object, 'intensity')).toBe(lamp.kind === 'light' ? lamp.intensity : 0)
    }
  })

  // One engine class makes every kind of light, and of material: the default is its kind's.
  it("falls back to its own kind's default, a light's and a material's", () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const sun = createActor('light', { light: 'directional' })
    const wide = { ...sun, engine: { light: { angularRadius: 'wide' } } }
    const lit = buildActor(testEngine, wide, NO_ASSETS, { editor: true })
    expect(Reflect.get(lit, 'angularRadius')).toBe(testEngine.light.directional().angularRadius)

    const crate = meshActor('box', 'Crate')
    const shiny: Actor = {
      ...crate,
      material: { ...crate.material, kind: 'phong' },
      engine: { material: { shininess: 'shiny' } },
    }
    const own = ownOf(buildActor(testEngine, shiny, NO_ASSETS, { editor: true }))
    expect(own && Reflect.get(own, 'shininess')).toBe(testEngine.material.meshPhong({}).shininess)
  })

  it('makes a material of the parameters the engine takes alone, and says the others', () => {
    const checked = checkedParameters('meshStandard', { roughness: 0.4, side: 'nowhere' })
    expect(checked.parameters).toEqual({ roughness: 0.4 })
    expect(checked.refused.map(fieldOf)).toEqual(['side'])
  })

  it('says the fields an older file left in a class its kind holds none of', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const lamp = { ...createActor('light', { light: 'point' }), engine: { object: { a: 1 } } }
    buildActor(testEngine, lamp, NO_ASSETS, { editor: true })
    expect(warn.mock.calls).toEqual([
      [`[trillion3d-editor] ${lamp.name}: a: a light holds no engine object fields`],
    ])
  })

  it('says a refusal once while each write brings it back, on that object only', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const actor = createActor('mesh', { shape: 'box' })
    const refusing = { ...actor, engine: { object: { nothingHere: 1 } } }
    const object = buildActor(testEngine, refusing, NO_ASSETS, { editor: true })
    applyValues(object, refusing, ownOf(object))
    applyValues(object, refusing, ownOf(object))
    expect(warn).toHaveBeenCalledTimes(1)
    buildActor(testEngine, refusing, NO_ASSETS, { editor: true })
    expect(warn).toHaveBeenCalledTimes(2)
  })

  it('says a field refused once while a slider gives it value after value', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const actor = createActor('mesh', { shape: 'box' })
    const object = buildActor(testEngine, actor, NO_ASSETS, { editor: true })
    for (const renderCustomDepth of [1, 2, 3]) {
      const scrubbed = { ...actor, engine: { object: { renderCustomDepth } } }
      applyValues(object, scrubbed, ownOf(object))
    }
    expect(warn).toHaveBeenCalledTimes(1)
  })

  it('says a field refused again once a write of it was taken between', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const actor = createActor('mesh', { shape: 'box' })
    const object = buildActor(testEngine, actor, NO_ASSETS, { editor: true })
    for (const renderCustomDepth of [1, true, 2]) {
      const written = { ...actor, engine: { object: { renderCustomDepth } } }
      applyValues(object, written, ownOf(object))
    }
    expect(warn).toHaveBeenCalledTimes(2)
  })
})

describe('the lighting channels', () => {
  const channels = { channel0: false, channel1: true, channel2: false }

  it('are written on a mesh and a light through their member', () => {
    const mesh = testEngine.object.mesh(testEngine.geometry.box(1, 1, 1), standard())
    const light = testEngine.light.point()
    expect(writeObjectFields(mesh, { lightingChannels: channels })).toEqual([])
    expect(writeObjectFields(light, { lightingChannels: channels })).toEqual([])
    expect({ ...mesh.lightingChannels }).toEqual(channels)
    expect({ ...light.lightingChannels }).toEqual(channels)
  })

  it('refuse anything but three switches', () => {
    const light = testEngine.light.point()
    const refused = writeObjectFields(light, { lightingChannels: { channel0: 1 } })
    expect(refused).toHaveLength(1)
    expect(refused[0]).toMatch(/^lightingChannels: /)
  })
})

describe('the fields of an effect pass', () => {
  it('are its parameters alone: never its own state or its methods', () => {
    const bloom = testEngine.effect.bloom()
    const { refused } = writePassFields(bloom, { intensity: 2, kind: 'depthOfField', changed: 1 })
    expect(refused.map(reason => reason.slice(0, reason.indexOf(':')))).toEqual(['kind', 'changed'])
    expect(bloom.intensity).toBe(2)
    expect(bloom.kind).toBe('bloom')
    expect(typeof Reflect.get(bloom, 'changed')).toBe('function')
  })

  // Not listed by name yet: written through its member, which takes the fields it names.
  it('writes a structured setting through its member', () => {
    const bloom = testEngine.effect.bloom()
    expect(writePassFields(bloom, { convolution: { intensity: 2 } }).refused).toEqual([])
    expect(bloom.convolution.intensity).toBe(2)
    expect(writePassFields(bloom, { matteBox: [] }).refused).toHaveLength(1)
    const lens = testEngine.effect.depthOfField()
    // JSON has no holes: a null entry leaves its own as it is.
    expect(writePassFields(lens, { matteBox: [null, { pitch: 5 }] }).refused).toEqual([])
    expect(lens.matteBox[1].pitch).toBe(5)
  })

  // Its member spreads what it is given: a value of another shape is refused, not lost.
  it.each([
    ['bloom', 'convolution', 5],
    ['bloom', 'convolution', { nothing: 1 }],
    ['bloom', 'convolution', { toString: 1 }],
    ['bloom', 'dirtMask', [{ intensity: 1 }]],
    ['bloom', 'dirtMask', { nothing: 1 }],
    ['bloom', 'levels', {}],
    ['bloom', 'levels', [{}, { nothing: 1 }]],
    ['depthOfField', 'matteBox', [{}, {}, {}, {}]],
    ['depthOfField', 'matteBox', [{ pitch: 5, nothing: 1 }]],
  ])('refuses a %s’s %s shaped as %j, and writes nothing of it', (kind, field, value) => {
    const pass = kind === 'bloom' ? testEngine.effect.bloom() : testEngine.effect.depthOfField()
    const before = JSON.stringify(Reflect.get(pass, field))
    expect(writePassFields(pass, { [field]: value }).refused).toHaveLength(1)
    expect(JSON.stringify(Reflect.get(pass, field))).toBe(before)
  })

  it('says which entry of a list it refuses', () => {
    const bloom = testEngine.effect.bloom()
    expect(writePassFields(bloom, { levels: [{}, { nothing: 1 }] }).refused).toEqual([
      'levels: entry 1 has no nothing',
    ])
  })

  // Fails once the engine lists them: then `STRUCTURED_PASS_SETTINGS` goes, and its gap section.
  it.each([
    ['bloom', 'levels'],
    ['bloom', 'convolution'],
    ['bloom', 'dirtMask'],
    ['depthOfField', 'matteBox'],
  ])('finds no name for a %s’s %s in the engine yet', (kind, field) => {
    const pass = kind === 'bloom' ? testEngine.effect.bloom() : testEngine.effect.depthOfField()
    const unnamed = new RegExp(`no field ${field}\\b`)
    expect(() => fieldsByName().get(pass, field)).toThrow(unnamed)
    expect(() => fieldsByName().set(pass, field, {})).toThrow(unnamed)
  })

  // Held to the rules its members read: a refused value leaves the pass as it was.
  it('refuses what the pass refuses, and writes nothing of it', () => {
    const bloom = testEngine.effect.bloom()
    const before = bloom.intensity
    expect(writePassFields(bloom, { intensity: -1 }).refused).toHaveLength(1)
    expect(bloom.intensity).toBe(before)
  })

  // What a post gives back: the fields it wrote alone, as they were, a colour as its channels.
  it('says what each field it wrote held before, none it refused or left', () => {
    const outline = testEngine.effect.outline()
    const thickness = outline.thickness
    const color = fieldsByName().get(outline, 'color')
    const { before } = writePassFields(outline, {
      color: [1, 0, 0],
      thickness: thickness + 1,
      nothing: 1,
    })
    expect(before).toEqual({ color, thickness })
    const bloom = testEngine.effect.bloom()
    const left = writePassFields(bloom, { intensity: null, threshold: bloom.threshold })
    expect(Object.keys(left.before)).toEqual(['threshold'])
  })
})
