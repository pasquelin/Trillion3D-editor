import { describe, expect, it } from 'vitest'
import type { EngineSchema } from '@/engine/engineSchema'
import { TRANSLATIONS } from '@/i18n'
import { i18n } from '@/i18n/i18n'
import { bladesVariety, grassType, grassVariety } from '@/features/foliage/foliageDefaults'
import { createActor, lightActor, meshActor } from '@/model/factory'
import { growsBlades, growsClearingBlades, type GrassType } from '@/model/foliage'
import type { Actor, ActorOf, JsonValue, LightType, MaterialDesc } from '@/model/level'
import { isRecord } from '@shared/guards'
import schemaJson from '../../../public/engine/schema.json'
import {
  CATEGORIES,
  CLASS_OF,
  hiddenNames,
  OPEN_CATEGORIES,
  placedFields,
  placedNames,
  skyWaitingNames,
  unplacedFields,
  type Place,
} from './engineCategories'
import { worldFacts } from './engineWorld'
import { needSentence } from './fieldNeeds'
import type { EngineTarget } from '@/model/engineFields'

// The generated file, read as the editor fetches it.
const schema = schemaJson as unknown as EngineSchema

const TARGETS: EngineTarget[] = ['object', 'material', 'light', 'physics']
/** The rows that change something as the actor stands: drawn, and not waiting on anything. */
const acting = (actor: Actor, place: Place, facts?: ReturnType<typeof worldFacts>) =>
  placedFields(schema, actor, place, facts).flatMap(group =>
    Object.keys(group.fields).filter(name => !group.blocked?.[name]),
  )
const names = (actor: Actor, place: Place) => acting(actor, place)
/** Every row drawn, greyed or not. */
const drawn = (actor: Actor, place: Place, facts?: ReturnType<typeof worldFacts>) =>
  placedFields(schema, actor, place, facts).flatMap(group => Object.keys(group.fields))
/** What one row waits on. */
const waits = (actor: Actor, place: Place, field: string, facts?: ReturnType<typeof worldFacts>) =>
  placedFields(schema, actor, place, facts)
    .map(group => group.blocked?.[field])
    .find(Boolean)
const light = (type: LightType) => lightActor(type, type)
/** A scene's grass: one type, on, growing a variety of blades. */
const meadow = (patch: Partial<GrassType> = {}): GrassType[] => [
  grassType({ id: 'meadow', varieties: [bladesVariety()], ...patch }),
]
/** The facts of a scene whose grass is `grass`: blades growing that clear under objects, by default. */
const grassFacts = (grass = meadow(), modules?: Record<string, boolean>) =>
  worldFacts(schema, {}, false, modules, grass.some(growsBlades), grass.some(growsClearingBlades))
const growing = grassFacts()

describe('Details’ engine rows in their categories', () => {
  it('place or hide each field once', () => {
    for (const target of TARGETS) {
      const placed = placedNames(target)
      expect(new Set(placed).size, target).toBe(placed.length)
      expect(
        placed.filter(name => hiddenNames(target).includes(name)),
        target,
      ).toEqual([])
    }
  })

  it('give every engine field a place or a reason to stay hidden', () => {
    const lamp = light('spot')
    const crate: Actor = { ...meshActor('box', 'Crate'), physics: 'dynamic' }
    const unplaced = [lamp, crate].flatMap(actor =>
      unplacedFields(schema, actor).flatMap(group => Object.keys(group.fields)),
    )

    expect(unplaced).toEqual([])
  })

  it('draw a field the engine adds, which no rule names yet, in Engine (advanced)', () => {
    const grown: EngineSchema = {
      ...schema,
      objects: {
        ...schema.objects,
        [CLASS_OF.light]: { ...schema.objects.light, glowNew: { type: 'number' } },
      },
    }

    expect(unplacedFields(grown, light('point'))).toEqual([
      { target: 'light', fields: { glowNew: { type: 'number' } } },
    ])
  })

  it('answer the same groups for actors given the same rows, which a memoised form keeps', () => {
    const crate = meshActor('box', 'Crate')
    const moved: Actor = { ...crate, transform: { ...crate.transform, position: [1, 2, 3] } }
    const falling: Actor = { ...crate, physics: 'dynamic' }

    expect(placedFields(schema, moved, 'rendering')).toBe(placedFields(schema, crate, 'rendering'))
    expect(unplacedFields(schema, moved)).toBe(unplacedFields(schema, crate))
    expect(placedFields(schema, falling, 'physics')).not.toBe(
      placedFields(schema, crate, 'physics'),
    )
    expect(placedFields(schema, light('spot'), 'light')).not.toBe(
      placedFields(schema, light('rectArea'), 'light'),
    )
  })

  it('show a light the rows of its own kind only', () => {
    expect(names(light('rectArea'), 'light')).toEqual(
      expect.arrayContaining(['width', 'height', 'intensityUnits']),
    )
    // A rectangle's source is its barn doors, their length acting once they stand up.
    expect(names(light('rectArea'), 'lightSource')).toEqual(['barnDoorAngle'])
    expect(names(light('point'), 'lightSource')).toEqual(
      expect.arrayContaining(['radius', 'softRadius', 'tubeLength']),
    )
    expect(names(light('point'), 'lightShafts')).toEqual([])
    expect(names(light('directional'), 'lightShafts')).toContain('shaftBloom')
    expect(names(light('ambient'), 'light')).toEqual([])
  })

  it('show the translucency of a material only while it lets light through', () => {
    const opaque = meshActor('box', 'Wall')
    const glass: Actor = { ...opaque, material: { ...opaque.material, opacity: 0.4 } }

    expect(names(opaque, 'translucency')).toEqual([])
    expect(names(glass, 'translucency')).toContain('litFrom')
  })

  it('show the matter of a body only on an actor that has one', () => {
    const still = meshActor('box', 'Crate')
    const falling: Actor = { ...still, physics: 'dynamic' }

    expect(names(still, 'physics')).toEqual([])
    expect(names(falling, 'physics')).toEqual(
      expect.arrayContaining(['gravityScale', 'physics', 'density']),
    )
  })

  it('show a material’s friction and restitution beside its preset and density', () => {
    const falling: Actor = { ...meshActor('box', 'Crate'), physics: 'dynamic' }
    const material = placedFields(schema, falling, 'physics').find(
      group => group.target === 'material',
    )

    expect(Object.keys(material?.fields ?? {})).toEqual(
      expect.arrayContaining(['physics', 'density', 'friction', 'restitution']),
    )
    expect(hiddenNames('material')).not.toContain('friction')
    expect(hiddenNames('material')).not.toContain('restitution')
  })

  it('name each category the panel draws', () => {
    expect(CATEGORIES).toContain('rendering')
  })
})

/** A box wearing `material`, `change` over the actor. */
const box = (material: Partial<MaterialDesc> = {}, change: Partial<ActorOf<'mesh'>> = {}) => {
  const fresh = meshActor('box', 'Box')
  return { ...fresh, ...change, material: { ...fresh.material, ...material } }
}
const blended = (blending: string) => box({}, { engine: { material: { blending } } })
const lamp = (type: LightType, fields: Record<string, JsonValue> = {}, castShadow = true) => ({
  ...lightActor(type, type),
  castShadow,
  engine: { light: fields },
})
const IMAGE = 'Textures/leaf.png'

describe('a mesh’s engine rows, each only while it changes the image', () => {
  const overrides = (actor: Actor) => names(actor, 'materialOverrides')

  it('cut out only an opaque surface with an image to read the alpha of', () => {
    expect(overrides(box())).not.toContain('alphaTest')
    expect(overrides(box({ map: IMAGE }))).toContain('alphaTest')
    expect(overrides(box({ map: IMAGE, opacity: 0.5 }))).not.toContain('alphaTest')
    expect(
      overrides(box({ map: IMAGE }, { engine: { material: { blending: 'additive' } } })),
    ).not.toContain('alphaTest')
  })

  it('leave the material’s rows out while a file is worn, its matter aside', () => {
    const worn = box({ map: IMAGE }, { materialFile: 'Materials/a.mtlx', physics: 'dynamic' })

    expect(overrides(worn)).toEqual([])
    expect(names(worn, 'translucency')).toEqual([])
    expect(names(worn, 'physics')).toEqual(expect.arrayContaining(['physics', 'density']))
  })

  it('never offer what no pixel reads', () => {
    expect(hiddenNames('material')).not.toContain('translucentDirectionalLightShadowQuality')
    expect(hiddenNames('object')).toEqual(expect.arrayContaining(['castsShadowMaps', 'farField']))
  })

  it('count alphaComposite at full opacity as the opaque surface it stays', () => {
    expect(names(blended('alphaComposite'), 'translucency')).toEqual([])
    expect(names(blended('additive'), 'translucency')).toContain('translucencyPass')
  })

  it('stop asking for a blending the frame would refuse on a transmissive surface', () => {
    const glass = box({ kind: 'physical', transmission: 0.5 })
    expect(overrides(glass)).not.toContain('blending')
    expect(overrides(box({ kind: 'physical' }))).toContain('blending')
  })

  it('give a shadow’s strength to a see-through surface that can cast one', () => {
    expect(overrides(box())).not.toContain('transparentShadow')
    expect(overrides(box({ opacity: 0.5 }))).toContain('transparentShadow')
    expect(overrides(box({ opacity: 0.5 }, { castShadow: false }))).not.toContain(
      'transparentShadow',
    )
  })

  it('smooth highlights only on a surface that has some', () => {
    expect(overrides(box())).toContain('normalCurvatureToRoughness')
    expect(overrides(box({ kind: 'basic' }))).not.toContain('normalCurvatureToRoughness')
    expect(overrides(box({ kind: 'lambert' }))).not.toContain('normalCurvatureToRoughness')
    expect(overrides(box({ roughness: 1 }))).not.toContain('normalCurvatureToRoughness')
  })

  it('offer two passes only to a see-through closed shape drawn on both sides', () => {
    const faces = { engine: { material: { side: 'double' } } }
    expect(names(box({ opacity: 0.5 }), 'translucency')).not.toContain('twoSidedPasses')
    expect(names(box({ opacity: 0.5 }, faces), 'translucency')).toContain('twoSidedPasses')
    expect(
      names(box({ opacity: 0.5 }, { ...faces, shape: 'plane' }), 'translucency'),
    ).not.toContain('twoSidedPasses')
  })

  it('read contact shadows only where lights reach the pixel', () => {
    const lit = { engine: { material: { litFrom: 'lights' } } }
    expect(names(box({ opacity: 0.5 }), 'translucency')).not.toContain('contactShadows')
    expect(names(box({ opacity: 0.5 }, lit), 'translucency')).toContain('contactShadows')
    expect(names(box({ kind: 'physical', transmission: 0.5 }), 'translucency')).toContain(
      'contactShadows',
    )
  })

  it('follow the level’s sky and the project’s switches', () => {
    const see = box({ opacity: 0.5 })
    const clouds = worldFacts(schema, {}, { atmosphere: true, clouds: true })
    expect(names(see, 'translucency')).not.toContain('cloudFog')
    expect(acting(see, 'translucency', clouds)).toContain('cloudFog')

    const rows = (actor: Actor, values: Record<string, unknown>) =>
      acting(actor, 'rendering', worldFacts(schema, values))
    expect(rows(box(), {})).not.toContain('holdout')
    expect(rows(box(), { propagateAlpha: true, primitiveAlphaHoldout: true })).toContain('holdout')
    const depth = box({}, { engine: { object: { renderMarkedDepth: true } } })
    expect(rows(depth, {})).not.toContain('markedDepthStencilValue')
    expect(rows(depth, { markedDepth: 3 })).toContain('markedDepthStencilValue')
    expect(rows(box(), { markedDepth: 0 })).not.toContain('renderMarkedDepth')
  })

  it('keep the shadow cache’s word out of Transform, in Rendering, while there is a shadow', () => {
    expect(names(box(), 'rendering')).toContain('mobility')
    expect(names(box({}, { castShadow: false }), 'rendering')).not.toContain('mobility')
  })

  it('let Mobility act on an object with no shadow while blades that clear under objects grow', () => {
    // `undersideObjects.ts`: a Movable object keeps the grass under it in Auto, which only a
    // variety that clears under objects reads (`bladesFrame.ts`, `sowVariety`).
    const shadowless = box({}, { castShadow: false })
    expect(acting(shadowless, 'rendering', growing)).toContain('mobility')
    expect(names(shadowless, 'rendering')).not.toContain('mobility')
    const keeping = grassFacts(meadow({ varieties: [bladesVariety({ clearUnderObjects: false })] }))
    expect(keeping.bladesGrow).toBe(true)
    expect(acting(shadowless, 'rendering', keeping)).not.toContain('mobility')
    expect(acting(box(), 'rendering', keeping)).toContain('mobility')
    expect(acting(shadowless, 'rendering', grassFacts(meadow(), { terrain: false }))).not.toContain(
      'mobility',
    )
  })

  it('keep what an object does to the grass under it in Rendering, for a mesh and no light', () => {
    expect(acting(box(), 'rendering', growing)).toContain('grassUnder')
    for (const place of [...CATEGORIES, 'light', 'shadows'] satisfies Place[])
      expect(drawn(light('spot'), place, growing)).not.toContain('grassUnder')
  })

  it('keep what loads first in Performance, for a mesh and no light', () => {
    expect(names(box(), 'performance')).toContain('loadPriority')
    for (const place of [...CATEGORIES, 'light', 'shadows'] satisfies Place[])
      expect(drawn(light('spot'), place, growing)).not.toContain('loadPriority')
  })

  it('give a compiled model whether it moves, what it does to the grass and what loads first, and no other row', () => {
    const rock = createActor('model', { name: 'Rock' })
    const places: Place[] = [...CATEGORIES, 'shadows', 'light', 'physics']
    const own = ['mobility', 'grassUnder']
    expect(places.flatMap(place => drawn(rock, place, growing))).toEqual([...own, 'loadPriority'])
    expect(acting(rock, 'rendering', growing)).toEqual(own)
    expect(acting(rock, 'performance', growing)).toEqual(['loadPriority'])
    expect(unplacedFields(schema, rock, growing)).toEqual([])
  })

  it('leave a compiled model’s Mobility on, as its meshes take it for their shadows', () => {
    // `placedRows.ts`, `inherited`: the root's mobility is its meshes' own, read for the shadow
    // cache (`castingMark.ts`, `MOVABLE_ROOT`) and the marks (`offsetRow.ts`), grass or none.
    const rock = createActor('model', { name: 'Rock' })
    const mobility = (facts: ReturnType<typeof worldFacts>) =>
      waits(rock, 'rendering', 'mobility', facts)
    const keeping = meadow({ varieties: [bladesVariety({ clearUnderObjects: false })] })
    expect(mobility(grassFacts([]))).toBeUndefined()
    expect(mobility(grassFacts(keeping))).toBeUndefined()
    expect(mobility(grassFacts(meadow(), { foliage: false }))).toBeUndefined()
    expect(mobility(growing)).toBeUndefined()
    // A mesh without a shadow still asks for its shadow first, as a model's mesh never can.
    expect(
      waits(box({}, { castShadow: false }), 'rendering', 'mobility', grassFacts(keeping)),
    ).toEqual({ turn: 'on', names: [{ key: 'inspector.castShadow' }] })
  })

  it('grey what a compiled model does to the grass under it while the foliage module is off', () => {
    // `undersideObjects.ts`, `lookModel`: a model clears nothing while its world's foliage is off.
    const rock = createActor('model', { name: 'Rock' })
    const off = grassFacts(meadow(), { foliage: false })
    const need = { own: 'modules.off.foliageRows' }
    expect(waits(rock, 'rendering', 'grassUnder', off)).toEqual(need)
    expect(waits(rock, 'rendering', 'grassUnder', growing)).toBeUndefined()
    // A mesh's triangles are read whatever the module says.
    expect(waits(box(), 'rendering', 'grassUnder', off)).toBeUndefined()
    i18n.addResourceBundle('fr', 'translation', TRANSLATIONS.fr, true, true)
    expect(needSentence(i18n.t, need, schema)).toContain('Édition › Modules…')
  })

  it('grey what an object does to the grass under it while no blades of grass grow', () => {
    const none = { say: 'bladesGrass' }
    const off = grassFacts
    expect(drawn(box(), 'rendering')).toContain('grassUnder')
    expect(waits(box(), 'rendering', 'grassUnder')).toEqual(none)
    expect(waits(box(), 'rendering', 'grassUnder', off(meadow({ enabled: false })))).toEqual(none)
    const copies = meadow({ varieties: [grassVariety({ mesh: 'Models/Tuft/manifest.json' })] })
    expect(waits(box(), 'rendering', 'grassUnder', off(copies))).toEqual(none)
    expect(waits(box(), 'rendering', 'grassUnder', off(meadow(), { terrain: false }))).toEqual(none)
    expect(waits(box(), 'rendering', 'grassUnder', growing)).toBeUndefined()
  })

  it('keep a shadow for a hidden actor only where one can be hidden', () => {
    expect(names(box(), 'shadows')).not.toContain('castHiddenShadow')
    expect(names(box({}, { visible: false }), 'shadows')).toContain('castHiddenShadow')
    expect(names(box({}, { parentId: 'group' }), 'shadows')).toContain('castHiddenShadow')
    expect(names(box({}, { visible: false, castShadow: false }), 'shadows')).not.toContain(
      'castHiddenShadow',
    )
  })

  it('read a body by what simulates it', () => {
    const body = (type: ActorOf<'mesh'>['physics'], physics: Record<string, JsonValue> = {}) =>
      box({}, { physics: type, engine: { physics } })

    expect(names(body('dynamic'), 'physics')).toContain('gravityScale')
    expect(names(body('static'), 'physics')).not.toContain('gravityScale')
    expect(names(body('static'), 'physics')).not.toContain('decorative')
    expect(names(body('dynamic'), 'collision')).toContain('ccd')
    expect(names(body('dynamic', { sensor: true }), 'collision')).not.toContain('ccd')
    expect(names(body('dynamic', { sensor: true }), 'physics')).not.toContain('friction')
    expect(names(body('dynamic', { sensor: true }), 'physics')).not.toContain('restitution')
    expect(names(body('dynamic'), 'physics')).toContain('density')
    expect(names(box({}, { physics: 'dynamic', mass: 3 }), 'physics')).not.toContain('density')
  })

  it('open the material’s own settings on sight', () => {
    expect(OPEN_CATEGORIES.has('materialOverrides')).toBe(true)
    expect(OPEN_CATEGORIES.has('translucency')).toBe(false)
  })
})

describe('a light’s engine rows, each only while it changes the image', () => {
  it('give up every shadow setting with the shadow', () => {
    expect(names(lamp('point'), 'contactShadow')).toContain('contactShadowLength')
    expect(names(lamp('point', {}, false), 'contactShadow')).not.toContain('contactShadowLength')
    expect(names(lamp('point'), 'shadows')).toContain('shadowResolutionScale')
    expect(names(lamp('point', {}, false), 'shadows')).toEqual([])
    expect(names(lamp('point', {}, false), 'rayTracedShadow')).toEqual([])
  })

  it('reach a shaft’s settings through its own switch, on a sun alone', () => {
    expect(names(lamp('point', { shaftBloom: true }), 'lightShafts')).toEqual([])
    const sun = names(lamp('directional'), 'lightShafts')
    expect(sun).toEqual(['shaftOcclusion', 'shaftBloom'].filter(name => sun.includes(name)))
    expect(names(lamp('directional', { shaftBloom: true }), 'lightShafts')).toEqual(
      expect.arrayContaining(['shaftBloomScale', 'shaftBloomTint', 'shaftOcclusionDepthRange']),
    )
    expect(names(lamp('directional', { shaftBloom: true }), 'lightShafts')).not.toContain(
      'shaftOcclusionDarkness',
    )
  })

  it('ask for a temperature, an exponent and traced rays once they are asked for', () => {
    expect(names(lamp('point'), 'light')).not.toContain('temperatureKelvin')
    expect(names(lamp('point', { useTemperature: true }), 'light')).toContain('temperatureKelvin')
    expect(names(lamp('point'), 'lightSource')).not.toContain('radialExponent')
    expect(names(lamp('point', { inverseSquared: false }), 'lightSource')).toContain(
      'radialExponent',
    )
    expect(
      names(lamp('point', { castRayTracedShadow: 'disabled' }), 'rayTracedShadow'),
    ).not.toContain('rayTracedShadowSamplesPerPixel')
  })

  it('drop the intensity’s unit where a lamp’s fall-off leaves it none', () => {
    expect(names(lamp('point'), 'light')).toContain('intensityUnits')
    expect(names(lamp('point', { inverseSquared: false }), 'light')).not.toContain('intensityUnits')
    expect(names(lamp('rectArea', { inverseSquared: false }), 'light')).toContain('intensityUnits')
  })

  it('let a light through skin only while it moves and casts', () => {
    expect(names(lamp('point'), 'lightAdvanced')).not.toContain('transmission')
    expect(names(lamp('point', { mobility: 'movable' }), 'lightAdvanced')).toContain('transmission')
    expect(names(lamp('point', { mobility: 'movable' }, false), 'lightAdvanced')).not.toContain(
      'transmission',
    )
  })

  it('draw a classic shadow’s bias and sharpness, a fade before the draw distance, a door’s length past flat', () => {
    expect(drawn(lamp('point'), 'shadows')).toEqual(
      expect.arrayContaining(['shadowBias', 'shadowSlopeBias', 'shadowSharpen']),
    )
    expect(drawn(lamp('point'), 'shadows')).not.toContain('shadowDistanceFadeoutFraction')
    expect(drawn(lamp('directional'), 'shadows')).toContain('shadowDistanceFadeoutFraction')
    // No draw distance: nothing to fade before; one set, the fade acts.
    expect(waits(lamp('point'), 'performance', 'maxDistanceFadeRange')).toBeTruthy()
    const far = lamp('point', { maxDrawDistance: 50 })
    expect(waits(far, 'performance', 'maxDistanceFadeRange')).toBeUndefined()
    // Doors lying flat shade nothing, whatever their length.
    expect(waits(lamp('rectArea'), 'lightSource', 'barnDoorLength')).toBeTruthy()
    const shading = lamp('rectArea', { barnDoorAngle: 45 })
    expect(waits(shading, 'lightSource', 'barnDoorLength')).toBeUndefined()
  })

  it('draw a sun’s cascades under its shadows, waiting for classic maps', () => {
    const sun = lamp('directional')
    expect(drawn(sun, 'shadows')).toEqual(
      expect.arrayContaining(['shadowDistance', 'shadowCascades', 'shadowCascadeExponent']),
    )
    // Paged shadows are the project's default: the cascades wait for them to be turned off.
    expect(waits(sun, 'shadows', 'shadowCascades')).toBeTruthy()
    expect(drawn(lamp('point'), 'shadows')).not.toContain('shadowCascades')
  })

  it('follow the sky for the air and the clouds, and the project for traced fields', () => {
    const rows = acting
    const sun = lamp('directional')
    const bare = worldFacts(schema)
    const sky = worldFacts(schema, {}, true)

    expect(rows(sun, 'atmosphereAndCloud', bare)).not.toContain('sunDiskTint')
    expect(rows(sun, 'atmosphereAndCloud', sky)).toContain('sunDiskTint')
    expect(rows(sun, 'cloudShadow', bare)).toEqual([])
    expect(rows(sun, 'cloudShadow', sky)).toContain('castCloudShadows')
    expect(rows(sun, 'fieldShadowCascade', sky)).toEqual([])
    expect(
      rows(sun, 'fieldShadowCascade', worldFacts(schema, { shadowVirtualEnable: false })),
    ).toContain('fieldShadowCascade')
    expect(rows(sun, 'hairShadow', sky)).toEqual([])
    expect(rows(sun, 'hairShadow', worldFacts(schema, { hairStrands: true }))).toContain(
      'castHairDeepShadow',
    )
  })
})

describe('a row that waits on something the person can turn on', () => {
  it('stays in sight and says what, the rows that mean nothing here staying out', () => {
    // A cut-out asks for an opaque surface and an image.
    expect(drawn(box(), 'materialOverrides')).toContain('alphaTest')
    expect(waits(box(), 'materialOverrides', 'alphaTest')).toEqual({ say: 'colorImage' })
    expect(waits(box({ map: IMAGE, opacity: 0.5 }), 'materialOverrides', 'alphaTest')).toEqual({
      say: 'opaqueSurface',
    })
    expect(waits(box({ map: IMAGE }), 'materialOverrides', 'alphaTest')).toBeUndefined()

    // A ground colour on a spot, a bulb's radius on a rectangle: nothing to wait for.
    expect(drawn(lamp('spot'), 'light')).not.toContain('groundColor')
    expect(drawn(lamp('rectArea'), 'lightSource')).toEqual(['barnDoorAngle', 'barnDoorLength'])
    expect(drawn(lamp('point'), 'lightShafts')).toEqual([])
  })

  it('names another row of the same form', () => {
    expect(waits(lamp('point'), 'light', 'temperatureKelvin')).toEqual({
      turn: 'on',
      names: [{ field: 'useTemperature', scope: 'objects.light' }],
    })
    expect(waits(lamp('point'), 'lightSource', 'radialExponent')).toEqual({
      turn: 'off',
      names: [{ field: 'inverseSquared', scope: 'objects.light' }],
    })
    expect(waits(lamp('point'), 'lightAdvanced', 'transmission')).toEqual({
      turn: 'set',
      names: [{ field: 'mobility', scope: 'objects.light' }],
      to: 'movable',
    })
    expect(waits(lamp('directional'), 'lightShafts', 'shaftBloomTint')).toEqual({
      turn: 'on',
      names: [{ field: 'shaftBloom', scope: 'objects.light' }],
    })
  })

  it('asks a second light of the sky for the Sun, by its choice, to shade the clouds', () => {
    // The words Details shows an engine field by, loaded as a form asks for them.
    i18n.addResourceBundle('fr', 'translation', TRANSLATIONS.fr, true, true)
    const sky = worldFacts(schema, {}, { atmosphere: true, clouds: true })
    const shading = (sun: Actor) => waits(sun, 'cloudShadow', 'shadowsClouds', sky)

    const need = shading(lamp('directional', { atmosphereSunIndex: 1 }))
    expect(need).toEqual({
      turn: 'set',
      names: [{ field: 'atmosphereSunIndex', scope: 'objects.light' }],
      to: 0,
    })
    expect(need && needSentence(i18n.t, need, schema)).toBe(
      'Mettez d’abord « Rang dans le ciel » sur « Soleil ».',
    )
    // The Sun, chosen or left as the engine holds it, waits on nothing of the kind.
    expect(shading(lamp('directional', { atmosphereSunIndex: 0 }))).toBeUndefined()
    expect(shading(lamp('directional'))).toBeUndefined()
  })

  it('names a row the studio draws itself, by the key of its label', () => {
    expect(waits(lamp('point', {}, false), 'contactShadow', 'contactShadowLength')).toEqual({
      turn: 'on',
      names: [{ key: 'inspector.castShadow' }],
    })
    expect(waits(box({}, { castShadow: false }), 'rendering', 'mobility')).toEqual({
      turn: 'on',
      names: [{ key: 'inspector.castShadow' }],
    })
    expect(
      waits(
        box({}, { shape: 'sphere', physics: 'dynamic', engine: { physics: { sensor: true } } }),
        'physics',
        'friction',
      ),
    ).toEqual({ turn: 'off', names: [{ field: 'sensor', scope: 'objects.body' }] })
  })

  it('names a part of the sky, the one it depends on first', () => {
    const sun = lamp('directional')
    const air = worldFacts(schema, {}, { atmosphere: true, clouds: false })
    const both = worldFacts(schema, {}, { atmosphere: true, clouds: true })

    expect(drawn(sun, 'cloudShadow')).toContain('castCloudShadows')
    expect(waits(sun, 'cloudShadow', 'castCloudShadows')).toEqual({ parts: ['atmosphere'] })
    expect(waits(sun, 'cloudShadow', 'castCloudShadows', air)).toEqual({ parts: ['clouds'] })
    expect(waits(sun, 'cloudShadow', 'castCloudShadows', both)).toBeUndefined()
    expect(waits(sun, 'lightShafts', 'shaftOcclusion')).toEqual({
      parts: ['atmosphere', 'heightFog'],
    })
  })

  it('names an engine setting', () => {
    expect(waits(box(), 'rendering', 'holdout')).toEqual({
      turn: 'on',
      names: [{ setting: 'propagateAlpha' }],
    })
    expect(
      waits(box(), 'rendering', 'holdout', worldFacts(schema, { propagateAlpha: true })),
    ).toEqual({ turn: 'on', names: [{ setting: 'primitiveAlphaHoldout' }] })
    expect(waits(lamp('directional'), 'fieldShadowCascade', 'fieldShadowCascade')).toEqual({
      turn: 'off',
      names: [{ setting: 'shadowVirtualEnable' }],
    })
    const depth = box({}, { engine: { object: { renderMarkedDepth: true } } })
    expect(waits(depth, 'rendering', 'markedDepthStencilValue')).toEqual({
      turn: 'set',
      names: [{ setting: 'markedDepth' }],
      to: 3,
    })
  })

  it('asks for a see-through surface, in the sentence of its own', () => {
    expect(drawn(box(), 'translucency')).toContain('translucencyPass')
    expect(waits(box(), 'translucency', 'translucencyPass')).toEqual({ say: 'seeThrough' })
    expect(waits(box({ opacity: 0.5 }), 'translucency', 'translucencyPass')).toBeUndefined()
  })

  it('stays out where a worn file holds the surface, a shadow-only one, or no body exists', () => {
    const worn = box({ map: IMAGE }, { materialFile: 'Materials/a.mtlx' })
    expect(drawn(worn, 'translucency')).toEqual([])
    expect(drawn(worn, 'materialOverrides')).toEqual([])
    expect(drawn(box({ kind: 'shadow' }), 'materialOverrides')).not.toContain('alphaTest')
    expect(drawn(box(), 'physics')).toEqual([])
    expect(drawn(box({}, { physics: 'static' }), 'physics')).not.toContain('gravityScale')
    expect(drawn(box({ kind: 'basic' }), 'materialOverrides')).not.toContain(
      'normalCurvatureToRoughness',
    )
    expect(drawn(box({ kind: 'basic', opacity: 0.5 }), 'translucency')).not.toContain('litFrom')
  })

  it('answers new groups when what it waits on changes, the same rows being drawn', () => {
    expect(placedFields(schema, box(), 'materialOverrides')).not.toBe(
      placedFields(schema, box({ map: IMAGE }), 'materialOverrides'),
    )
  })

  it('stays out of what a section’s Paste could write', () => {
    for (const group of placedFields(schema, box(), 'translucency'))
      expect(Object.keys(group.blocked ?? {}).every(name => name in group.fields)).toBe(true)
  })
})

describe('the engine rows’ values', () => {
  const frenchValues = (TRANSLATIONS.fr as { engineFields: { values: unknown } }).engineFields
    .values
  const englishValues = (TRANSLATIONS.en as { engineFields: { values: unknown } }).engineFields
    .values
  const word = (values: unknown, ...path: string[]) =>
    path.reduce<unknown>((at, part) => (isRecord(at) ? at[part] : undefined), values)

  it('are all words in French and in English, for every menu the panel draws', () => {
    const missing = TARGETS.flatMap(target => {
      const fields = schema.objects[CLASS_OF[target]]
      return placedNames(target).flatMap(name => {
        const choices = fields[name]?.enum ?? []
        return choices.flatMap(choice =>
          [frenchValues, englishValues]
            .filter(
              values =>
                typeof word(values, 'objects', CLASS_OF[target], name, String(choice)) !== 'string',
            )
            .map(() => `${target}.${name}.${String(choice)}`),
        )
      })
    })

    expect(missing).toEqual([])
  })

  it('slide where the engine bounds them', () => {
    const [group] = placedFields(schema, box({ map: IMAGE }), 'materialOverrides')

    expect(group?.fields.alphaTest).toMatchObject({ minimum: 0, maximum: 1 })
  })
})

describe('the engine rows of a module the project switched off', () => {
  // A body's and a vehicle's fields act in the simulation alone: none drawn, wherever placed.
  it('draws none of a body’s or a vehicle’s, in its section or in Engine (advanced)', () => {
    const car: Actor = { ...meshActor('box', 'Car'), physics: 'dynamic' }
    const on = worldFacts(schema)
    const off = worldFacts(schema, {}, false, { physics: false })
    const targets = (facts: ReturnType<typeof worldFacts>) =>
      [
        ...placedFields(schema, car, 'physics', facts),
        ...placedFields(schema, car, 'collision', facts),
        ...placedFields(schema, car, 'vehicle', facts),
        ...unplacedFields(schema, car, facts),
      ].map(group => group.target)

    expect(targets(on)).toEqual(expect.arrayContaining(['physics']))
    expect(targets(off)).not.toContain('physics')
    expect(targets(off)).not.toContain('vehicle')
    expect(drawn(car, 'rendering', off)).toEqual(drawn(car, 'rendering', on))
  })
})

describe('the engine rows that read the sky, while the project switches it off', () => {
  // A sun's air and clouds, the shafts it casts through the fog: nothing reads them without it.
  it('draws none of a sun’s air, clouds and fogged shafts, its other rows kept', () => {
    const sun = light('directional')
    const on = worldFacts(schema, {}, true)
    const off = worldFacts(schema, {}, true, { sky: false })

    expect(drawn(sun, 'atmosphereAndCloud', on)).toContain('atmosphereSun')
    expect(drawn(sun, 'cloudShadow', on)).toContain('castCloudShadows')
    expect(drawn(sun, 'atmosphereAndCloud', off)).toEqual([])
    expect(drawn(sun, 'cloudShadow', off)).toEqual([])
    expect(drawn(sun, 'lightShafts', off)).not.toContain('shaftOcclusion')
    expect(drawn(sun, 'lightShafts', off)).toContain('shaftBloom')
  })
})

describe('the sky’s facts in Details, while the project switches the sky off', () => {
  // The level keeps its sky saved: the world draws none of it.
  it('holds no part of the sky, whatever the level keeps of it', () => {
    expect(worldFacts(schema, {}, true).skyHas('atmosphere')).toBe(true)
    expect(worldFacts(schema, {}, true, { sky: false }).skyHas('atmosphere')).toBe(false)
  })

  // A part is turned on nowhere then: every row that waits on one is the sky's, and goes with it.
  it('has every row that waits on a part of the sky go with the sky', () => {
    for (const target of TARGETS) expect(skyWaitingNames(target), target).toEqual([])
  })
})
