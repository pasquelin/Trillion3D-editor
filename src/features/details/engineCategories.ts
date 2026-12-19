import type { EngineSchema, FieldSchema } from '@/engine/engineSchema'
import { cachedOn } from '@/engines/core/cachedOn'
import { kept } from '@/helpers/format'
import {
  LIGHT_FILE_FIELDS,
  iesFileOf,
  takesField,
  takesIesProfile,
  targetsOfKind,
  type EngineTarget,
} from '@/model/engineFields'
import type { Actor, ActorOf, LightType, SkyPartName } from '@/model/level'
import { machineOf } from '@/model/machine'
import { SKY_PART_NEEDS } from '@/model/skyDrawn'
import { kindOf, kindReads, shadingReads } from '@/runtime/materialParams'
import { isItemList } from '@/features/settings/schemaControl'
import { boundedFields } from './engineFieldBounds'
import { needOff, needOn, type Need, type NeededName } from './fieldNeeds'
import { worldFacts, type WorldFacts } from './engineWorld'

/**
 * Where each engine field of an actor is drawn in Details: in its category and order, inside the
 * studio's own section when it has one (Transform, Shadows, Light, Material, Physics), else in a
 * section named after its category. The fields themselves come from `public/engine/schema.json`; this file only
 * lays them out, and says which ones an actor cannot use: a field that means nothing for it is not
 * drawn, one that waits on something the person can turn on is greyed and says what. A field the
 * engine adds and this file does not place lands in Engine (advanced).
 */

/** The schema class a target's fields are read from. */
export const CLASS_OF = {
  object: 'object',
  material: 'material',
  light: 'light',
  physics: 'body',
  vehicle: 'vehicle',
} satisfies Record<EngineTarget, keyof EngineSchema['objects']>

/**
 * The engine module a target's fields are of (`projectModules.ts`): a body's and a vehicle's act in
 * the simulation alone. While the project switches it off, none of them is drawn — in its section,
 * a category or Engine (advanced) — and `engine.setActorFields` refuses them.
 */
export const TARGET_MODULES: Readonly<Partial<Record<EngineTarget, string>>> = {
  physics: 'physics',
  vehicle: 'physics',
}

/** The studio's sections that take engine rows after their own; a vehicle's, its machine's parts. */
type HostSection = 'shadows' | 'light' | 'lightPattern' | 'physics' | 'collision' | VehiclePart

type VehiclePart =
  | 'vehicle'
  | 'vehicleEngine'
  | 'vehicleGearbox'
  | 'vehicleTyres'
  | 'vehicleSuspension'
  | 'vehicleSteering'
  | 'vehicleBrakes'
  | 'vehicleAssists'
  | 'vehicleLean'
  | 'vehicleTracks'
  | 'vehicleChassis'

/**
 * A vehicle's sections, in the order Details draws them: its wheels, then its machine — engine,
 * gearbox, tyres, suspension, steering, brakes, the aids between the driver and the wheels, a
 * motorcycle's lean, a tracked vehicle's tracks, and how its body meets the ground and the air.
 */
export const VEHICLE_PARTS: readonly VehiclePart[] = [
  'vehicle',
  'vehicleEngine',
  'vehicleGearbox',
  'vehicleTyres',
  'vehicleSuspension',
  'vehicleSteering',
  'vehicleBrakes',
  'vehicleAssists',
  'vehicleLean',
  'vehicleTracks',
  'vehicleChassis',
]

/** The categories the studio has no section for. */
export type Category =
  | 'materialOverrides'
  | 'translucency'
  | 'translucencySelfShadowing'
  | 'rendering'
  | 'lightSource'
  | 'lightAdvanced'
  | 'contactShadow'
  | 'rayTracedShadow'
  | 'lightShafts'
  | 'atmosphereAndCloud'
  | 'cloudShadow'
  | 'fieldShadowCascade'
  | 'hairShadow'
  | 'performance'

/** In the order Details draws them. */
export const CATEGORIES: readonly Category[] = [
  'materialOverrides',
  'translucency',
  'translucencySelfShadowing',
  'rendering',
  'lightSource',
  'lightAdvanced',
  'contactShadow',
  'rayTracedShadow',
  'lightShafts',
  'atmosphereAndCloud',
  'cloudShadow',
  'fieldShadowCascade',
  'hairShadow',
  'performance',
]

/** The categories that hold what people touch most, open on sight; the others wait, folded. */
export const OPEN_CATEGORIES: ReadonlySet<Category> = new Set(['materialOverrides'])

export type Place = HostSection | Category

/** Whether a row means anything for `actor`; a vehicle's reads its kind's machine in `schema`. */
type Condition = (actor: Actor, world: WorldFacts, schema?: EngineSchema) => boolean

/** What a row waits on that the person can turn on: while it does not hold, the row is greyed. */
type Requirement = { holds: Condition; need: Need }

/**
 * `when`: whether the row means anything for this actor at all, its kind and what it wears; without
 * it the row is not drawn. `needs`: what the row waits on, in the order to do it, the first one
 * missing being what its tooltip asks for. A row with neither always acts.
 */
type Rule = {
  place: Place
  fields: readonly string[]
  when?: Condition
  needs?: readonly Requirement[]
  /**
   * The engine module the rows act through (`projectModules.ts`): none drawn while the project
   * switches it off — a sun's air and clouds, a material's fog are the sky's — and, placed, none
   * left over to Engine (advanced) either.
   */
  module?: string
}

const both =
  (...conditions: Condition[]): Condition =>
  (actor, world, schema) =>
    conditions.every(condition => condition(actor, world, schema))

const lightIs =
  (...kinds: LightType[]) =>
  (actor: Actor) =>
    actor.kind === 'light' && kinds.includes(actor.light)
const LAMP = lightIs('directional', 'point', 'spot', 'rectArea')
const LOCAL = lightIs('point', 'spot', 'rectArea')
const BULB = lightIs('point', 'spot')
const SUN = lightIs('directional')
const RECT = lightIs('rectArea')
/** The barn doors' angle from which they lie flat and shade nothing. */
const BARN_DOORS_FLAT = 88
/** One of a light's own engine fields, or what the engine holds until one is set. */
const lightField = (actor: Actor, name: string, unset: unknown) =>
  (actor.kind === 'light' ? actor.engine?.light?.[name] : undefined) ?? unset
const lightRow = (field: string): NeededName => ({ field, scope: 'objects.light' })
const lightOn = (name: string, unset = false): Requirement => ({
  holds: actor => lightField(actor, name, unset) === true,
  need: { turn: 'on', names: [lightRow(name)] },
})
/** A light's number taken past 0, where `unset` is what the engine holds until one is set. */
const lightRaised = (name: string, unset: number): Requirement => ({
  holds: actor => lightField(actor, name, unset) !== 0,
  need: { turn: 'raise', names: [lightRow(name)], past: 0 },
})
const lightOff = (name: string, unset = false): Requirement => ({
  holds: actor => lightField(actor, name, unset) === false,
  need: { turn: 'off', names: [lightRow(name)] },
})

/** Any of these parts of the sky (`modules/sky/descriptor.ts`: a part absent is off). */
const skyHolds = (...parts: SkyPartName[]): Requirement => ({
  holds: (_, world) => parts.some(part => world.skyHas(part)),
  need: { parts },
})
/** `skyDrawn.ts` says which part a part waits on: asked for first, then the part itself. */
const withWhatItNeeds = (part: SkyPartName): Requirement[] => {
  const needed = SKY_PART_NEEDS[part]
  return needed === undefined ? [skyHolds(part)] : [skyHolds(needed), skyHolds(part)]
}
const AIR = skyHolds('atmosphere')
const CLOUDS = withWhatItNeeds('clouds')

const settingOn = (name: string): Requirement => ({
  holds: (_, world) => world.setting(name) === true,
  need: { turn: 'on', names: [{ setting: name }] },
})
/** On unless the project turned it off. */
const settingLeftOn = (name: string): Requirement => ({
  holds: (_, world) => world.setting(name) !== false,
  need: { turn: 'on', names: [{ setting: name }] },
})
const settingOff = (name: string): Requirement => ({
  holds: (_, world) => world.setting(name) === false,
  need: { turn: 'off', names: [{ setting: name }] },
})

/**
 * A light that draws a shadow: what the shadow reads reads nothing without one (`shadowPlan`). The
 * two sides of a contact are kept all the same: an eye or hair pixel reads them regardless.
 */
const CAST: Requirement = {
  holds: actor => actor.kind === 'light' && actor.castShadow,
  need: needOn('inspector.castShadow'),
}
/** `lightRecord.ts`: a bulb that does not fall off as the inverse square has no unit to read. */
const HAS_UNIT: Requirement = {
  holds: (actor, world) => !BULB(actor) || lightOn('inverseSquared', true).holds(actor, world),
  need: { turn: 'on', names: [lightRow('inverseSquared')] },
}
/** A lamp wearing a light pattern: its fade and, on a rectangle, its cone act. */
const FUNCTIONED: Requirement = {
  holds: actor => actor.kind === 'light' && !!actor.lightPattern,
  need: { say: 'lightPattern' },
}
/** The lights that take an IES profile (`takesIesProfile`). */
const WEARS_IES = (actor: Actor): actor is ActorOf<'light'> =>
  actor.kind === 'light' && takesIesProfile(actor.light)
/** A point or spot light wearing an IES file: its brightness rows act. */
const HAS_IES_PROFILE: Requirement = {
  holds: actor => actor.kind === 'light' && !!iesFileOf(actor),
  need: { say: 'iesProfile' },
}
const SKY_SUN = lightOn('atmosphereSun', true)
/** `sunPart.ts`, `atmosphereSun.ts`: what the air reads of a sun, and what the clouds read. */
const SUN_IN_AIR = [AIR, SKY_SUN]
const SUN_IN_CLOUDS = [...CLOUDS, SKY_SUN]
const CLOUD_SHADOW_MAP = [...SUN_IN_CLOUDS, settingLeftOn('cloudShadowMap')]
const CLOUD_SHADOW = [...CLOUD_SHADOW_MAP, lightOn('castCloudShadows')]
const CLOUD_SHADOW_TUNED: Requirement[] = [...CLOUD_SHADOW, lightRaised('cloudShadowStrength', 1)]
/** `fieldShadow.ts`: the traced far shadow belongs to classic maps. */
const CLASSIC_MAPS = settingOff('shadowVirtualEnable')
const HAIR = settingOn('hairStrands')

const meshOf = (actor: Actor): ActorOf<'mesh'> | null => (actor.kind === 'mesh' ? actor : null)
const blendingOf = (mesh: ActorOf<'mesh'>) => mesh.engine?.material?.blending ?? 'normal'
/** The blendings that compose with the background: an opaque pass has nothing behind to add to. */
const COMPOSING: ReadonlySet<unknown> = new Set([
  'additive',
  'subtractive',
  'multiply',
  'alphaHoldout',
])

/** `materialBlending.ts`, `surface.ts`: what the engine draws in its transparent pass. */
function blended(mesh: ActorOf<'mesh'>): boolean {
  const { material } = mesh
  return (
    kindOf(material) === 'shadow' ||
    (material.opacity ?? 1) < 1 ||
    transmissive(mesh) ||
    COMPOSING.has(blendingOf(mesh))
  )
}
const transmissive = ({ material }: ActorOf<'mesh'>) =>
  kindOf(material) === 'physical' && (material.transmission ?? 0) > 0

/** Worn from a file, the mesh's own material and its engine fields wait underneath. */
const OWN_MATERIAL: Condition = actor => actor.kind === 'mesh' && !actor.materialFile
const drawnSurface: Condition = actor =>
  actor.kind === 'mesh' && kindOf(actor.material) !== 'shadow'
const ownSurface = both(OWN_MATERIAL, drawnSurface)
const objectRow = (field: string): NeededName => ({ field, scope: 'objects.object' })
const materialRow = (field: string): NeededName => ({ field, scope: 'objects.material' })
const SEE_THROUGH: Requirement = {
  holds: actor => {
    const mesh = meshOf(actor)
    return mesh !== null && blended(mesh)
  },
  need: { say: 'seeThrough' },
}
const OPAQUE: Requirement = {
  holds: actor => {
    const mesh = meshOf(actor)
    return mesh !== null && !blended(mesh)
  },
  need: { say: 'opaqueSurface' },
}
const NO_TRANSMISSION: Requirement = {
  holds: actor => {
    const mesh = meshOf(actor)
    return mesh !== null && !transmissive(mesh)
  },
  need: { turn: 'zero', names: [{ key: 'inspector.fields.transmission' }] },
}
const NO_WIREFRAME: Requirement = {
  holds: actor => !meshOf(actor)?.material.wireframe,
  need: needOff('inspector.fields.wireframe'),
}
/** `blendLightSource.ts`: a basic surface is lit by nothing, whatever the mode. */
const unlit = ({ material }: ActorOf<'mesh'>) => !kindReads(kindOf(material)).lit
/** Whether a light can reach the pixel of this surface at all: a transmissive one always does. */
const litSurface: Condition = actor => {
  const mesh = meshOf(actor)
  return mesh !== null && (transmissive(mesh) || !unlit(mesh))
}
const FORWARD: Requirement = {
  holds: actor => {
    const mesh = meshOf(actor)
    return mesh !== null && (transmissive(mesh) || mesh.engine?.material?.litFrom === 'lights')
  },
  need: { turn: 'set', names: [materialRow('litFrom')], to: 'lights' },
}
/** `blendLightSource.ts`: what each light is evaluated for at the pixel, not read from a volume. */
const LIT_AT_PIXEL = [SEE_THROUGH, FORWARD]
/** `blendLightSource.ts:37-40`: the modes choose nothing for a surface that no light reaches. */
const lightingChosen: Condition = actor => {
  const mesh = meshOf(actor)
  return mesh !== null && !unlit(mesh) && kindOf(mesh.material) !== 'shadow'
}
/** `undersideObjects.ts`: what clears the grass under an object reads blades, and nothing else. */
const BLADES: Requirement = {
  holds: (_, world) => world.bladesGrow,
  need: { say: 'bladesGrass' },
}
/** `undersideObjects.ts`, `lookModel`: a compiled model clears nothing while its world's foliage
 *  module is off; a mesh's triangles are read all the same. */
const MODEL_FOLIAGE: Requirement = {
  holds: (actor, world) => actor.kind !== 'model' || world.moduleOn('foliage'),
  need: { own: 'modules.off.foliageRows' },
}
const CASTING_MESH: Requirement = {
  holds: actor => actor.kind === 'mesh' && actor.castShadow,
  need: needOn('inspector.castShadow'),
}
/** `undersideObjects.ts`, `modeOf`: what an object's mobility changes of the grass, its `auto`, read
 *  by the blades that clear under objects alone (`bladesFrame.ts`, `sowVariety`). */
const CLEARING_BLADES: Condition = (_, world) => world.bladesClearUnderObjects
/** `objectShadowFeed.ts:108`: an object's volume shadow, off in a default project. */
const VOLUME_SHADOWS = [settingOff('shadowVirtualEnable'), settingOn('translucentObjectShadows')]
/** `objectShadowFeed.ts:141`, `objectShadowDraw.ts`: what the material's volume shadow rows act on. */
const VOLUME_SHADOW: Requirement[] = [
  ...VOLUME_SHADOWS,
  SEE_THROUGH,
  CASTING_MESH,
  {
    holds: actor => meshOf(actor)?.engine?.object?.castVolumetricTranslucentShadow === true,
    need: { turn: 'on', names: [objectRow('castVolumetricTranslucentShadow')] },
  },
]
/** A pane's shadow follows its opacity alone (`objectShadowDraw.ts`, `writeShadowLaw`). */
const NOT_PANE: Requirement = {
  holds: actor => {
    const mesh = meshOf(actor)
    return (
      !mesh || !(mesh.engine?.material?.transparentShadow === true && blendingOf(mesh) === 'normal')
    )
  },
  need: { turn: 'off', names: [materialRow('transparentShadow')] },
}
const SELF_SHADOW: Requirement[] = [
  ...VOLUME_SHADOW,
  NO_TRANSMISSION,
  {
    holds: actor => meshOf(actor)?.engine?.material?.litFrom !== 'lights',
    need: { turn: 'change', names: [materialRow('litFrom')] },
  },
]

/** `transparentShadow.ts:63-68`: a see-through surface with its shadow as dark as it is opaque. */
const CASTS_BY_OPACITY: Requirement[] = [
  CASTING_MESH,
  {
    holds: actor => {
      const mesh = meshOf(actor)
      return mesh !== null && (mesh.material.opacity ?? 1) < 1
    },
    need: { turn: 'lower', names: [{ key: 'inspector.fields.opacity' }], past: 1 },
  },
  {
    holds: actor => {
      const mesh = meshOf(actor)
      return mesh !== null && blendingOf(mesh) === 'normal'
    },
    need: { turn: 'set', names: [materialRow('blending')], to: 'normal' },
  },
  NO_TRANSMISSION,
]

/** `shadeWgsl.ts:265`: it raises a roughness, on a surface whose kind has a highlight to show. */
const highlighted: Condition = actor => {
  const mesh = meshOf(actor)
  if (!mesh) return false
  const kind = kindOf(mesh.material)
  return kind !== 'basic' && kind !== 'lambert'
}
const HAS_ROUGHNESS: Requirement = {
  holds: actor => {
    const material = meshOf(actor)?.material
    if (!material) return false
    return (
      !kindReads(kindOf(material)).metalRough ||
      (material.roughness ?? 1) < 1 ||
      Boolean(material.roughnessMap) ||
      (material.clearcoat ?? 0) > 0
    )
  },
  need: { turn: 'lower', names: [{ key: 'inspector.fields.roughness' }], past: 1 },
}

/** The faces a mesh draws: its engine field, else what its shape and its shading model ask. */
function drawsBothSides(mesh: ActorOf<'mesh'>): boolean {
  const side = mesh.engine?.material?.side
  if (typeof side === 'string') return side === 'double'
  return mesh.shape === 'plane' || shadingReads(mesh.material.shadingModel).twoSided
}
const BOTH_SIDES: Requirement = {
  holds: actor => {
    const mesh = meshOf(actor)
    return mesh !== null && drawsBothSides(mesh)
  },
  need: { turn: 'set', names: [materialRow('side')], to: 'double' },
}
/** `statics.ts`, `surface.ts:81`, `plan.ts:57`: a plane's triangles all face one way. */
const closedShape: Condition = actor => meshOf(actor)?.shape !== 'plane'

const hasBody: Condition = actor => actor.kind === 'mesh' && actor.physics !== 'none'
const dynamicBody: Condition = actor => actor.kind === 'mesh' && actor.physics === 'dynamic'

/** Left out, not greyed, once the vehicle sets one of `others`: the engine refuses the two
 *  together. */
const besides =
  (...others: string[]): Condition =>
  actor =>
    actor.kind === 'mesh' && others.every(other => actor.engine?.vehicle?.[other] === undefined)

/** Read only while the vehicle's `field` is one of `values`, its own or its kind's machine's: a
 *  gearbox's shift points on an automatic one, a cast's rounding on a cylinder. */
const vehicleIs =
  (field: string, ...values: string[]): Condition =>
  (actor, _world, schema) => {
    const own = actor.kind === 'mesh' ? actor.engine?.vehicle?.[field] : undefined
    const value = own ?? schema?.vehicleKinds[machineOf(actor)]?.defaults[field]
    return values.includes(String(value))
  }
const NOT_SENSOR: Requirement = {
  holds: actor => meshOf(actor)?.engine?.physics?.sensor !== true,
  need: { turn: 'off', names: [{ field: 'sensor', scope: 'objects.body' }] },
}

/** Each target's rules, in the order each place draws them. */
const RULES: Record<EngineTarget, readonly Rule[]> = {
  light: [
    // Light: after Intensity, Light Color, Attenuation Radius and the cone, which the light
    // section models.
    { place: 'light', fields: ['intensityUnits'], when: LOCAL, needs: [HAS_UNIT] },
    { place: 'light', fields: ['groundColor'], when: lightIs('hemisphere') },
    {
      place: 'light',
      fields: ['useIesBrightness'],
      when: WEARS_IES,
      needs: [HAS_IES_PROFILE],
    },
    {
      place: 'light',
      fields: ['iesBrightnessScale'],
      when: WEARS_IES,
      needs: [HAS_IES_PROFILE, lightOn('useIesBrightness')],
    },
    { place: 'light', fields: ['width', 'height'], when: lightIs('rectArea') },
    { place: 'light', fields: ['angularRadius'], when: SUN },
    { place: 'light', fields: ['useTemperature'], when: LAMP },
    {
      place: 'light',
      fields: ['temperatureKelvin'],
      when: LAMP,
      needs: [lightOn('useTemperature')],
    },
    { place: 'lightSource', fields: ['radius', 'tubeLength', 'softRadius'], when: BULB },
    { place: 'lightSource', fields: ['inverseSquared'], when: BULB },
    {
      place: 'lightSource',
      fields: ['radialExponent'],
      when: BULB,
      needs: [lightOff('inverseSquared', true)],
    },
    { place: 'lightAdvanced', fields: ['indirectLightingIntensity', 'fogScattering'], when: LAMP },
    { place: 'lightAdvanced', fields: ['specularShare', 'diffuseShare'], when: LAMP },
    { place: 'lightAdvanced', fields: ['softAngle'], when: SUN },
    { place: 'lightAdvanced', fields: ['inverseExposureBlend'], when: LOCAL },
    { place: 'lightAdvanced', fields: ['mobility'], when: LAMP },
    // `fields.ts:335`: a light through skin has to move and to cast.
    {
      place: 'lightAdvanced',
      fields: ['transmission'],
      when: LAMP,
      needs: [
        CAST,
        {
          holds: actor => lightField(actor, 'mobility', '') === 'movable',
          need: { turn: 'set', names: [lightRow('mobility')], to: 'movable' },
        },
      ],
    },
    { place: 'lightAdvanced', fields: ['forwardShadingPriority'], when: SUN },
    // A lamp's shadow in the fog needs a shadow; a sun's also gates the clouds' shade.
    {
      place: 'lightAdvanced',
      fields: ['shadowsFog'],
      when: LAMP,
      needs: [{ ...CAST, holds: (actor, world) => SUN(actor) || CAST.holds(actor, world) }],
    },
    {
      place: 'lightPattern',
      fields: ['lightPatternFadeDistance', 'lightPatternDisabledBrightness'],
      when: LAMP,
      needs: [FUNCTIONED],
    },
    {
      place: 'lightPattern',
      fields: ['lightPatternConeAngle'],
      when: lightIs('rectArea'),
      needs: [FUNCTIONED],
    },
    { place: 'shadows', fields: ['shadowResolutionScale'], when: LOCAL, needs: [CAST] },
    { place: 'shadows', fields: ['castTranslucentShadows'], when: LAMP, needs: [CAST] },
    { place: 'contactShadow', fields: ['contactShadowLength'], when: LAMP, needs: [CAST] },
    {
      place: 'contactShadow',
      fields: ['contactShadowLengthInWorldSpace'],
      when: LAMP,
      needs: [CAST, lightRaised('contactShadowLength', 0)],
    },
    {
      place: 'contactShadow',
      fields: ['contactShadowCastingIntensity', 'contactShadowNonCastingIntensity'],
      when: LAMP,
    },
    { place: 'rayTracedShadow', fields: ['castRayTracedShadow'], when: LAMP, needs: [CAST] },
    {
      place: 'rayTracedShadow',
      fields: ['rayTracedShadowSamplesPerPixel'],
      when: LAMP,
      needs: [
        CAST,
        {
          holds: actor => lightField(actor, 'castRayTracedShadow', '') !== 'disabled',
          need: { turn: 'away', names: [lightRow('castRayTracedShadow')], from: 'disabled' },
        },
      ],
    },
    {
      place: 'lightShafts',
      module: 'sky',
      fields: ['shaftOcclusion'],
      when: SUN,
      needs: [skyHolds('atmosphere', 'heightFog')],
    },
    {
      place: 'lightShafts',
      module: 'sky',
      fields: ['shaftOcclusionDarkness'],
      when: SUN,
      needs: [lightOn('shaftOcclusion')],
    },
    // Read by the bloom too, so it goes with both of them, not with its namesake.
    {
      place: 'lightShafts',
      fields: ['shaftOcclusionDepthRange'],
      when: SUN,
      needs: [
        {
          holds: (actor, world) =>
            lightOn('shaftOcclusion').holds(actor, world) ||
            lightOn('shaftBloom').holds(actor, world),
          need: { turn: 'on', names: [lightRow('shaftOcclusion'), lightRow('shaftBloom')] },
        },
      ],
    },
    // `lightShafts/frame.ts:103`: drawn for a directional light alone.
    { place: 'lightShafts', fields: ['shaftBloom'], when: SUN },
    {
      place: 'lightShafts',
      fields: [
        'shaftBloomScale',
        'shaftBloomThreshold',
        'shaftBloomMaxBrightness',
        'shaftBloomTint',
      ],
      when: SUN,
      needs: [lightOn('shaftBloom')],
    },
    { place: 'atmosphereAndCloud', module: 'sky', fields: ['atmosphereSun'], when: SUN },
    {
      place: 'atmosphereAndCloud',
      module: 'sky',
      fields: ['atmosphereSunIndex'],
      when: SUN,
      needs: [SKY_SUN],
    },
    {
      place: 'atmosphereAndCloud',
      module: 'sky',
      fields: ['sunDiskTint', 'transmittancePerPixel'],
      when: SUN,
      needs: SUN_IN_AIR,
    },
    {
      place: 'atmosphereAndCloud',
      module: 'sky',
      fields: ['shadowsAir'],
      when: SUN,
      needs: [...SUN_IN_AIR, CAST],
    },
    {
      place: 'cloudShadow',
      module: 'sky',
      fields: ['castCloudShadows'],
      when: SUN,
      needs: CLOUD_SHADOW_MAP,
    },
    {
      place: 'cloudShadow',
      module: 'sky',
      fields: ['cloudShadowStrength'],
      when: SUN,
      needs: CLOUD_SHADOW,
    },
    {
      place: 'cloudShadow',
      module: 'sky',
      fields: [
        'cloudShadowOnSurfaceStrength',
        'cloudShadowOnAtmosphereStrength',
        'cloudShadowExtentKm',
        'cloudShadowResolutionScale',
        'cloudShadowRaySamplesScale',
        'cloudShadowDepthBiasKm',
      ],
      when: SUN,
      needs: CLOUD_SHADOW_TUNED,
    },
    {
      place: 'cloudShadow',
      module: 'sky',
      fields: ['shadowsClouds'],
      when: SUN,
      needs: [
        ...SUN_IN_CLOUDS,
        CAST,
        {
          holds: actor => lightField(actor, 'atmosphereSunIndex', 0) !== 1,
          need: { turn: 'set', names: [lightRow('atmosphereSunIndex')], to: 0 },
        },
      ],
    },
    // `cloudShadow.ts:43`: the sun's light inside the clouds, whether or not they cast.
    {
      place: 'cloudShadow',
      module: 'sky',
      fields: ['cloudScatteredLuminanceScale'],
      when: SUN,
      needs: SUN_IN_CLOUDS,
    },
    // `lightShadowSchema.ts`: the cascades a classic shadow draws, near the eye.
    {
      place: 'shadows',
      fields: [
        'shadowDistance',
        'shadowCascades',
        'shadowCascadeExponent',
        'shadowCascadeTransition',
      ],
      when: SUN,
      needs: [CAST, CLASSIC_MAPS],
    },
    // `light.ts:173`: a classic shadow's bias and filter; the virtual maps place their own.
    {
      place: 'shadows',
      fields: ['shadowBias', 'shadowSlopeBias', 'shadowSharpen'],
      when: LAMP,
      needs: [CAST, CLASSIC_MAPS],
    },
    {
      place: 'shadows',
      fields: ['shadowDistanceFadeoutFraction'],
      when: SUN,
      needs: [CAST, CLASSIC_MAPS],
    },
    {
      place: 'fieldShadowCascade',
      fields: ['fieldShadowCascade'],
      when: SUN,
      needs: [CLASSIC_MAPS],
    },
    {
      place: 'fieldShadowCascade',
      fields: [
        'fieldShadowDistance',
        'fieldShadowTraceDistance',
        'fieldShadowRayStartOffsetDepthScale',
      ],
      when: SUN,
      needs: [CLASSIC_MAPS, lightOn('fieldShadowCascade', true)],
    },
    { place: 'hairShadow', fields: ['castHairDeepShadow'], when: LAMP, needs: [HAIR, CAST] },
    {
      place: 'hairShadow',
      fields: ['hairDeepShadowLayerDistribution'],
      when: LAMP,
      needs: [HAIR, CAST, lightOn('castHairDeepShadow')],
    },
    { place: 'performance', fields: ['maxDrawDistance'], when: LOCAL },
    // `light.ts:190`: a fade before the draw distance, none without one.
    {
      place: 'performance',
      fields: ['maxDistanceFadeRange'],
      when: LOCAL,
      needs: [lightRaised('maxDrawDistance', 0)],
    },
    // A rectangle's four barn doors shade its face's light from where they stand; from 88° up they
    // lie flat (`lightSourceSettings.ts`), whatever their length.
    { place: 'lightSource', fields: ['barnDoorAngle'], when: RECT },
    {
      place: 'lightSource',
      fields: ['barnDoorLength'],
      when: RECT,
      needs: [
        {
          holds: actor =>
            Number(lightField(actor, 'barnDoorAngle', BARN_DOORS_FLAT)) < BARN_DOORS_FLAT,
          need: { turn: 'lower', names: [lightRow('barnDoorAngle')], past: BARN_DOORS_FLAT },
        },
      ],
    },
  ],
  object: [
    // Lighting, listed under Cast Shadow — which the studio's section models.
    {
      place: 'shadows',
      fields: ['castContactShadow'],
      // `contactSceneWgsl.ts`: the ray marches the opaque depth, which a blended surface is not in.
      needs: [OPAQUE, settingLeftOn('contactShadows')],
    },
    {
      place: 'shadows',
      fields: ['castHiddenShadow'],
      // `placement/hidden.ts`: only for what is hidden, by itself or by a parent.
      needs: [
        CASTING_MESH,
        {
          holds: actor => !actor.visible || actor.parentId !== null,
          need: { say: 'hiddenActor' },
        },
      ],
    },
    {
      place: 'shadows',
      fields: ['castVolumetricTranslucentShadow'],
      when: OWN_MATERIAL,
      needs: [...VOLUME_SHADOWS, SEE_THROUGH, CASTING_MESH],
    },
    // `collect.ts:140`: every shape here is made at run time, out of the fields until asked.
    {
      place: 'shadows',
      fields: ['affectDistanceFieldLighting'],
      needs: [CASTING_MESH, settingOn('runtimeMeshFields')],
    },
    // `blend/prepare.ts:47`, read for blended items; a worn file blends by its own mode.
    {
      place: 'rendering',
      fields: ['renderOrder'],
      needs: [
        {
          holds: actor => {
            const mesh = meshOf(actor)
            return mesh !== null && (Boolean(mesh.materialFile) || blended(mesh))
          },
          need: { say: 'seeThrough' },
        },
      ],
    },
    {
      place: 'rendering',
      fields: ['renderMarkedDepth'],
      needs: [
        {
          holds: (_, world) => world.setting('markedDepth') !== 0,
          need: { turn: 'change', names: [{ setting: 'markedDepth' }] },
        },
      ],
    },
    {
      place: 'rendering',
      fields: ['markedDepthStencilValue'],
      // `markedDepthOptions.ts:38`: only mode 3 writes the stencil.
      needs: [
        {
          holds: (_, world) => world.setting('markedDepth') === 3,
          need: { turn: 'set', names: [{ setting: 'markedDepth' }], to: 3 },
        },
        {
          holds: actor => meshOf(actor)?.engine?.object?.renderMarkedDepth === true,
          need: { turn: 'on', names: [objectRow('renderMarkedDepth')] },
        },
      ],
    },
    {
      place: 'rendering',
      fields: ['holdout'],
      needs: [settingOn('propagateAlpha'), settingOn('primitiveAlphaHoldout')],
    },
    // `mobilityState.ts:102`: a shadow cache's word, a mesh without a shadow in no cache; and
    // `undersideObjects.ts:318`: a Movable object keeps the blades of grass under it in Auto, which
    // only the blades that clear under objects read. A compiled model's root passes it to its
    // meshes (`placedRows.ts`, `inherited`), which cast as compiled, out of the editor's reach: it
    // acts on their shadows (`castingMark.ts`, `MOVABLE_ROOT`) and marks (`offsetRow.ts`) always.
    {
      place: 'rendering',
      fields: ['mobility'],
      needs: [
        {
          ...CASTING_MESH,
          holds: (actor, world) =>
            actor.kind !== 'mesh' ||
            CASTING_MESH.holds(actor, world) ||
            CLEARING_BLADES(actor, world),
        },
      ],
    },
    // `offsetSwitches.ts:69`: who sees the object beyond the views.
    {
      place: 'rendering',
      fields: ['visibleInReflections', 'visibleInRayTracing', 'affectIndirectLighting'],
    },
    // `object3d.ts`: what the object does to the grass under it, whatever the grass says; only
    // blades are cleared (`undersideObjects.ts`), none while no grass grows them.
    { place: 'rendering', fields: ['grassUnder'], needs: [BLADES, MODEL_FOLIAGE] },
    { place: 'performance', fields: ['maxDrawDistance'] },
    // `offsetSwitches.ts`: what loads first, on the engine's one scale (`LOAD_PRIORITY`).
    { place: 'performance', fields: ['loadPriority'] },
  ],
  material: [
    // `plan.ts:41`: a transmissive surface takes no other blending; the frame would refuse it.
    {
      place: 'materialOverrides',
      fields: ['blending'],
      when: ownSurface,
      needs: [
        {
          holds: actor => {
            const mesh = meshOf(actor)
            return mesh !== null && (!transmissive(mesh) || blendingOf(mesh) !== 'normal')
          },
          need: NO_TRANSMISSION.need,
        },
      ],
    },
    // `pageWgsl.ts:184`: an alpha of 1 is never cut; `materialRecord.ts:72`: blended, it is not read.
    {
      place: 'materialOverrides',
      fields: ['alphaTest'],
      when: ownSurface,
      needs: [
        OPAQUE,
        {
          holds: actor => Boolean(meshOf(actor)?.material.map),
          need: { say: 'colorImage' },
        },
      ],
    },
    // `drawn.ts:72`: a wireframe is drawn from both sides.
    { place: 'materialOverrides', fields: ['side'], when: ownSurface, needs: [NO_WIREFRAME] },
    {
      place: 'materialOverrides',
      fields: ['transparentShadow'],
      when: OWN_MATERIAL,
      needs: CASTS_BY_OPACITY,
    },
    { place: 'materialOverrides', fields: ['sky'], when: OWN_MATERIAL },
    {
      place: 'materialOverrides',
      fields: ['normalCurvatureToRoughness'],
      when: both(ownSurface, highlighted),
      needs: [HAS_ROUGHNESS],
    },
    {
      place: 'translucency',
      fields: ['litFrom'],
      when: both(OWN_MATERIAL, lightingChosen),
      needs: [SEE_THROUGH, NO_TRANSMISSION],
    },
    {
      place: 'translucency',
      fields: ['contactShadows'],
      when: both(OWN_MATERIAL, litSurface),
      needs: LIT_AT_PIXEL,
    },
    {
      place: 'translucency',
      fields: ['twoSidedPasses'],
      when: both(OWN_MATERIAL, closedShape),
      needs: [SEE_THROUGH, BOTH_SIDES, NO_WIREFRAME],
    },
    {
      place: 'translucency',
      fields: ['translucencyPass'],
      when: OWN_MATERIAL,
      needs: [SEE_THROUGH],
    },
    // `fogCompose.ts:110`: no fog or haze to work out for each pixel.
    {
      place: 'translucency',
      module: 'sky',
      fields: ['computeFogPerPixel'],
      when: OWN_MATERIAL,
      needs: [SEE_THROUGH, skyHolds('atmosphere', 'heightFog')],
    },
    {
      place: 'translucency',
      module: 'sky',
      fields: ['cloudFog'],
      when: OWN_MATERIAL,
      needs: [SEE_THROUGH, ...CLOUDS, settingLeftOn('cloudRenderTarget')],
    },
    // `shadowWgsl.ts:76`: the project's switch already lets every local light's shadow through.
    {
      place: 'translucency',
      fields: ['translucentLocalLightShadow'],
      when: both(OWN_MATERIAL, litSurface),
      needs: [
        ...LIT_AT_PIXEL,
        {
          holds: (_, world) => world.setting('shadowTranslucentLocalLights') !== true,
          need: { turn: 'off', names: [{ setting: 'shadowTranslucentLocalLights' }] },
        },
      ],
    },
    // `shadowWgsl.ts:80,112`: nothing read without the shadow, nothing to choose once all trace.
    {
      place: 'translucency',
      fields: ['translucentLocalLightShadowQuality'],
      when: both(OWN_MATERIAL, litSurface),
      needs: [
        ...LIT_AT_PIXEL,
        {
          holds: (actor, world) =>
            meshOf(actor)?.engine?.material?.translucentLocalLightShadow === true ||
            world.setting('shadowTranslucentLocalLights') === true,
          need: {
            turn: 'on',
            names: [
              materialRow('translucentLocalLightShadow'),
              { setting: 'shadowTranslucentLocalLights' },
            ],
          },
        },
        settingLeftOn('shadowVirtualEnable'),
        {
          holds: (_, world) => !(Number(world.setting('shadowTranslucentQuality')) > 0),
          need: { turn: 'zero', names: [{ setting: 'shadowTranslucentQuality' }] },
        },
      ],
    },
    // `pipelines.ts:171`, `surfaceRecord.ts:240`: read for a see-through surface alone.
    {
      place: 'translucency',
      fields: ['translucentDirectionalLightShadowQuality'],
      when: both(OWN_MATERIAL, litSurface),
      needs: [SEE_THROUGH],
    },
    {
      place: 'translucencySelfShadowing',
      fields: ['translucentShadowDensityScale', 'translucentShadowStartOffset'],
      when: OWN_MATERIAL,
      needs: [...VOLUME_SHADOW, NOT_PANE],
    },
    {
      place: 'translucencySelfShadowing',
      fields: ['translucentSelfShadowDensityScale', 'translucentSelfShadowSecondOpacity'],
      when: both(OWN_MATERIAL, lightingChosen),
      needs: [...SELF_SHADOW, NOT_PANE],
    },
    {
      place: 'translucencySelfShadowing',
      fields: ['translucentSelfShadowSecondDensityScale'],
      when: both(OWN_MATERIAL, lightingChosen),
      needs: [
        ...SELF_SHADOW,
        NOT_PANE,
        {
          holds: actor =>
            Number(meshOf(actor)?.engine?.material?.translucentSelfShadowSecondOpacity ?? 0) > 0,
          need: {
            turn: 'raise',
            names: [materialRow('translucentSelfShadowSecondOpacity')],
            past: 0,
          },
        },
      ],
    },
    // `readWgsl.ts:111`, `fragmentWgsl.ts:107`: a subsurface surface's light seen through it.
    {
      place: 'translucencySelfShadowing',
      fields: ['translucentBackscatteringExponent'],
      when: both(
        OWN_MATERIAL,
        lightingChosen,
        actor => meshOf(actor)?.material.shadingModel === 'subsurface',
      ),
      needs: [
        ...SELF_SHADOW,
        {
          holds: actor =>
            (meshOf(actor)?.material.subsurfaceColor ?? '#000000').toLowerCase() !== '#000000',
          need: { say: 'subsurfaceColor' },
        },
      ],
    },
    // The physical material: what a body wearing it is made of.
    { place: 'physics', fields: ['physics'], when: hasBody },
    // `commands.cpp:51`: worked out for a dynamic body that names no mass. Left out, not greyed,
    // once one is named: the mass row resets to a number, never back to none.
    {
      place: 'physics',
      fields: ['density'],
      when: both(dynamicBody, actor => meshOf(actor)?.mass === undefined),
    },
    // `Material.friction`, `restitution`, `rubber` and `print`: the material's own, over its
    // preset's, for every body wearing it; a body's own wins over them (its rows below).
    { place: 'physics', fields: ['friction', 'restitution'], when: hasBody, needs: [NOT_SENSOR] },
    {
      place: 'physics',
      module: 'marks',
      fields: ['rubber', 'print'],
      when: hasBody,
      needs: [NOT_SENSOR],
    },
  ],
  physics: [
    // Jolt: gravity and continuous detection act on what the simulation moves.
    { place: 'physics', fields: ['gravityScale'], when: dynamicBody },
    { place: 'physics', fields: ['friction', 'restitution'], needs: [NOT_SENSOR] },
    // `PhysicsBodyOptions.rubber` and `print`: what a tyre leaves on the body, read by the tyre
    // marks alone; a sensor no tyre ever touches.
    { place: 'physics', module: 'marks', fields: ['rubber', 'print'], needs: [NOT_SENSOR] },
    // `collisionChannels.ts:316`: on a body that stays put, moving ones would pass through it.
    { place: 'physics', fields: ['decorative'], when: dynamicBody },
    // `bodyInstance.ts:4`: the simulation spins and wakes what it moves.
    { place: 'physics', fields: ['maxAngularVelocity', 'startAwake'], when: dynamicBody },
    // `objectPhysics.ts:121`: what slows, weighs and turns a body the simulation moves.
    {
      place: 'physics',
      fields: ['damping', 'centerOfMassOffset', 'inertiaScale'],
      when: dynamicBody,
    },
    { place: 'collision', fields: ['sensor'] },
    { place: 'collision', fields: ['ccd'], when: dynamicBody, needs: [NOT_SENSOR] },
  ],
  // `vehicleSpec.ts`, `vehicleSpecParts.ts`, `vehicleWheelSpec.ts`: each kind drawn only what it
  // reads (`hiddenOf`); of the pairs the engine refuses together (`vehicleRefusals.ts`
  // VEHICLE_PAIRS, `vehicleWheelRefusals.ts` WHEEL_PAIRS), each drawn only while the other is
  // unset. The solver's own iterations and rank, and whether the vehicle acts at all, are left to
  // Engine (advanced).
  vehicle: [
    { place: 'vehicle', fields: ['wheelRadius', 'wheelWidth', 'wheelSpecs'] },
    { place: 'vehicleEngine', fields: ['maxTorque'], when: besides('torquePerKg') },
    { place: 'vehicleEngine', fields: ['torquePerKg'], when: besides('maxTorque') },
    {
      place: 'vehicleEngine',
      fields: [
        'idleRPM',
        'maxRPM',
        'torqueCurve',
        'clutch',
        'engineInertia',
        'engineDamping',
        'engineBraking',
      ],
    },
    // `VehicleSoundOptions`: what the vehicle sounds like — whether it is heard, its engine's
    // cylinders, strokes and timbre, its volume —, the vehicle sounds module's alone.
    { place: 'vehicleEngine', module: 'vehicleSounds', fields: ['sound'] },
    { place: 'vehicleGearbox', fields: ['gearbox', 'gears'] },
    { place: 'vehicleGearbox', fields: ['reverse'], when: besides('reverseGears') },
    { place: 'vehicleGearbox', fields: ['reverseGears'], when: besides('reverse') },
    // `VehicleDrivelineSpec.gearbox`: a manual one stays in the gear the driver puts it in.
    {
      place: 'vehicleGearbox',
      fields: ['shiftUpRPM', 'shiftDownRPM'],
      when: vehicleIs('gearbox', 'automatic'),
    },
    { place: 'vehicleGearbox', fields: ['switchTime', 'clutchReleaseTime', 'switchLatency'] },
    // `VehicleDrivelineSpec.differentials`: given, they replace those `drive`, `limitedSlip` and
    // `finalDrive` make.
    {
      place: 'vehicleGearbox',
      fields: ['drive', 'finalDrive', 'limitedSlip'],
      when: besides('differentials'),
    },
    { place: 'vehicleGearbox', fields: ['centreLimitedSlip'] },
    {
      place: 'vehicleGearbox',
      fields: ['differentials'],
      when: besides('drive', 'finalDrive', 'limitedSlip'),
    },
    {
      place: 'vehicleTyres',
      fields: [
        'grip',
        'longitudinalGrip',
        'lateralGrip',
        'wheelInertia',
        'wheelDamping',
        'rollingResistance',
      ],
    },
    // `VehicleMarksOptions`: what the vehicle's tyres leave, the tyre marks module's alone.
    { place: 'vehicleTyres', module: 'marks', fields: ['marks'] },
    {
      place: 'vehicleSuspension',
      fields: ['suspensionFrequency', 'suspensionDamping'],
      when: besides('suspensionStiffness'),
    },
    {
      place: 'vehicleSuspension',
      fields: ['suspensionStiffness', 'suspensionDampingRate'],
      when: besides('suspensionFrequency', 'suspensionDamping'),
    },
    {
      place: 'vehicleSuspension',
      fields: [
        'suspensionTravel',
        'suspensionPreload',
        'suspensionDirection',
        'suspensionForcePoint',
        'camber',
        'toe',
      ],
    },
    { place: 'vehicleSuspension', fields: ['antiRoll'], when: besides('antiRollBars') },
    { place: 'vehicleSuspension', fields: ['antiRollBars'], when: besides('antiRoll') },
    { place: 'vehicleSteering', fields: ['maxSteerAngle'], when: besides('turnRadius') },
    { place: 'vehicleSteering', fields: ['turnRadius'], when: besides('maxSteerAngle') },
    { place: 'vehicleSteering', fields: ['steerTime', 'steeringAxis'] },
    { place: 'vehicleBrakes', fields: ['brakeTorque', 'handbrakeTorque', 'brakeGrip'] },
    // `VehicleDrivingSpec`: how the vehicle answers its driver beyond the module's controller.
    {
      place: 'vehicleAssists',
      fields: ['tractionLimit', 'antiLock', 'steerGrip', 'pedalTime', 'centreTime'],
    },
    // `VehicleDrivingSpec.coastBrake`: what an automatic gearbox's vehicle comes to rest by.
    { place: 'vehicleAssists', fields: ['coastBrake'], when: vehicleIs('gearbox', 'automatic') },
    { place: 'vehicleLean', fields: ['maxLean', 'leanControl', 'leanSteerLimit'] },
    {
      place: 'vehicleLean',
      fields: ['leanFrequency', 'leanDamping'],
      when: besides('leanStiffness'),
    },
    {
      place: 'vehicleLean',
      fields: ['leanStiffness', 'leanDampingRate'],
      when: besides('leanFrequency', 'leanDamping'),
    },
    { place: 'vehicleLean', fields: ['leanIntegral', 'leanIntegralDecay', 'leanSmoothing'] },
    {
      place: 'vehicleTracks',
      fields: [
        'trackTurn',
        'trackGrip',
        'trackSlide',
        'sprockets',
        'trackInertia',
        'trackDamping',
        'trackBrakeTorque',
      ],
    },
    { place: 'vehicleChassis', fields: ['airDrag', 'maxPitchRollAngle', 'gravity', 'wheelCast'] },
    // `VehicleChassisSpec`: a cylinder cast's rounding, the slope a ray or a sphere stands on.
    {
      place: 'vehicleChassis',
      fields: ['wheelCastRounding'],
      when: vehicleIs('wheelCast', 'cylinder'),
    },
    {
      place: 'vehicleChassis',
      fields: ['maxWheelSlope'],
      when: vehicleIs('wheelCast', 'ray', 'sphere'),
    },
    { place: 'vehicleChassis', fields: ['wheelTestInterval'] },
  ],
}

/**
 * Fields never drawn: the ones the editor models on the actor (its own rows say them), the
 * bookkeeping of the engine's objects, and those that need what the editor cannot give yet — a
 * material graph (world position offset, displacement, the opacity mask), body shadows, a
 * view owner, vertex colours (the Details audit in `docs/fr/`). And those no pixel reads, whatever
 * the state: a row that can change nothing is no help (`docs/fr/ecarts-moteur.md`).
 */
const HIDDEN: Record<EngineTarget, ReadonlySet<string>> = {
  light: new Set([
    'color',
    'intensity',
    'distance',
    'innerConeAngle',
    'outerConeAngle',
    'castShadow',
    'visible',
    'needsUpdate',
    'type',
    'name',
    'renderOrder',
    'castsShadowMaps',
    'farField',
    'evaluateWorldPositionOffset',
    'worldPositionOffsetDisableDistance',
    'worldPositionOffsetWritesVelocity',
    'shadowCacheInvalidation',
    'firstPerson',
    'firstPersonWorldSpaceRepresentation',
    'castHiddenShadow',
    'holdout',
    'castContactShadow',
    'affectDistanceFieldLighting',
    'castCapsuleDirectShadow',
    'castVolumetricTranslucentShadow',
    'castCapsuleIndirectShadow',
    'capsuleIndirectShadowMinVisibility',
    'ownerNoSee',
    'onlyOwnerSee',
    'renderMarkedDepth',
    'markedDepthStencilValue',
    // `offsetSwitches.ts:69`: what sees a drawn object; a light draws none.
    'visibleInReflections',
    'visibleInRayTracing',
    'affectIndirectLighting',
    // A light has no surface to clear the grass under.
    'grassUnder',
    // A light loads nothing of its own that a load priority would rank.
    'loadPriority',
    // A file is the actor's own field (the light's IES row), the one writer of the engine's id
    // of it; `iesBrightness` is the brightness the engine reads from that file, never typed.
    ...LIGHT_FILE_FIELDS,
    'iesBrightness',
    // The editor's own word for its markers (`object3d.ts:367`), never a person's.
    'editorHelper',
    'matrixAutoUpdate',
    'matrixWorldNeedsUpdate',
  ]),
  object: new Set([
    // The editor's own word for its markers (`object3d.ts:367`), never a person's.
    'editorHelper',
    // `castingMark.ts:87`: on a mesh of one primitive, what Cast Shadow already says.
    'castsShadowMaps',
    // `object3d.ts:101`: « it changes nothing of the image drawn ».
    'farField',
    'type',
    'name',
    'visible',
    'castShadow',
    'matrixAutoUpdate',
    'matrixWorldNeedsUpdate',
    'evaluateWorldPositionOffset',
    'worldPositionOffsetDisableDistance',
    'worldPositionOffsetWritesVelocity',
    'shadowCacheInvalidation',
    'castCapsuleDirectShadow',
    'castCapsuleIndirectShadow',
    'capsuleIndirectShadowMinVisibility',
    'firstPerson',
    'firstPersonWorldSpaceRepresentation',
    'ownerNoSee',
    'onlyOwnerSee',
  ]),
  material: new Set([
    // `surfaceRecord.ts:289`: written to the surface, and no pass reads them.
    'color',
    // The Material section models it, with the shading models that read it.
    'subsurfaceColor',
    'emissive',
    'emissiveIntensity',
    'metalness',
    'roughness',
    'opacity',
    'transparent',
    'vertexColors',
    'allowNegativeEmissive',
    'opacityMaskClipValue',
    'ditherOpacityMask',
    'maxWorldPositionOffset',
    'alwaysEvaluateWorldPositionOffset',
    'displacementMagnitude',
    'displacementCenter',
    'displacementFadeStart',
    'displacementFadeEnd',
    'version',
    'needsUpdate',
    'domain',
  ]),
  physics: new Set(['type', 'mass']),
  // The Vehicle section's own rows: its kind, and its wheels among the body's children.
  vehicle: new Set(['kind', 'wheels']),
}

/**
 * What `actor`'s object of `target` never draws: the fields the table hides, on a vehicle what its
 * kind does not read, which the engine refuses on it — every field of a body that is none —, and on
 * a compiled model every field but its own.
 */
function hiddenOf(schema: EngineSchema, actor: Actor, target: EngineTarget) {
  const table = HIDDEN[target]
  // A compiled model's object takes its own few fields (`MODEL_OBJECT_FIELDS`), never a mesh's.
  const hidden = (name: string) => table.has(name) || !takesField(actor.kind, target, name)
  if (target !== 'vehicle') return hidden
  const ignored = schema.vehicleKinds[machineOf(actor)]?.ignored
  return (name: string) => ignored === undefined || name in ignored || hidden(name)
}

/** The engine classes an actor has fields of now, which Details draws: a mesh's body only once its
 *  physics makes it one, and wheels only under a dynamic one; none of a module the project
 *  switched off (`TARGET_MODULES`). */
export function targetsOf(actor: Actor, world: WorldFacts): EngineTarget[] {
  return targetsOfKind(actor.kind).filter(target => {
    if (!world.moduleOn(TARGET_MODULES[target])) return false
    if (actor.kind !== 'mesh') return true
    if (target === 'physics') return actor.physics !== 'none'
    return target !== 'vehicle' || actor.physics === 'dynamic'
  })
}

export type PlacedFields = {
  target: EngineTarget
  fields: Record<string, FieldSchema>
  /** The rows that wait on something the person can turn on, each with what it waits on. */
  blocked?: Readonly<Record<string, Need>>
}

/**
 * The groups answered for one schema, by the field names they hold and what those wait on: the same
 * rows give the same objects, so the memoised forms they feed keep their drawing while an actor is
 * edited.
 */
const answered = new WeakMap<EngineSchema, Map<string, PlacedFields[]>>()

function heldGroups(
  schema: EngineSchema,
  named: {
    target: EngineTarget
    names: readonly string[]
    blocked?: Readonly<Record<string, Need>>
    /** A vehicle's kind, whose items' fields its rows draw (`readBy`). */
    machine?: string
  }[],
  build: () => PlacedFields[],
): PlacedFields[] {
  const key = JSON.stringify(named)
  return kept(
    cachedOn(answered, schema, () => new Map()),
    key,
    build,
  )
}

/** The engine rows `place` draws for `actor`, by target, in `RULES`' order. */
export function placedFields(
  schema: EngineSchema,
  actor: Actor,
  place: Place,
  world: WorldFacts = worldFacts(schema),
): PlacedFields[] {
  const named = targetsOf(actor, world).flatMap(target => {
    const known = schema.objects[CLASS_OF[target]]
    const rules = RULES[target].filter(
      rule =>
        rule.place === place &&
        world.moduleOn(rule.module) &&
        (rule.when?.(actor, world, schema) ?? true),
    )
    const hidden = hiddenOf(schema, actor, target)
    const names = rules.flatMap(rule => rule.fields).filter(name => name in known && !hidden(name))
    const drawn = new Set(names)
    const blocked = Object.fromEntries(
      rules.flatMap(rule => {
        const need = rule.needs?.find(one => !one.holds(actor, world))?.need
        return need ? rule.fields.filter(name => drawn.has(name)).map(name => [name, need]) : []
      }),
    )
    return names.length
      ? [
          {
            target,
            names,
            ...(Object.keys(blocked).length ? { blocked } : undefined),
            ...(target === 'vehicle' ? { machine: machineOf(actor) } : undefined),
          },
        ]
      : []
  })
  return heldGroups(schema, named, () =>
    named.map(({ target, names, blocked }) => {
      const known = schema.objects[CLASS_OF[target]]
      const read = readBy(schema, actor, target)
      return {
        target,
        fields: boundedFields(
          `objects.${CLASS_OF[target]}`,
          Object.fromEntries(
            names.flatMap((name): [string, FieldSchema][] => {
              const field = known[name]
              return field ? [[name, read(field)]] : []
            }),
          ),
        ),
        ...(blocked ? { blocked } : undefined),
      }
    }),
  )
}

/**
 * A field as `actor` reads it: a vehicle's list of items without the fields its kind never reads,
 * which the engine refuses on it as it refuses them on the vehicle — a car's own wheel takes no
 * track's grip. Any other as it is.
 */
function readBy(schema: EngineSchema, actor: Actor, target: EngineTarget) {
  const ignored = target === 'vehicle' ? schema.vehicleKinds[machineOf(actor)]?.ignored : undefined
  return (field: FieldSchema): FieldSchema => {
    if (!ignored || !isItemList(field)) return field
    const read = Object.entries(field.items.properties).filter(([name]) => !(name in ignored))
    return { ...field, items: { ...field.items, properties: Object.fromEntries(read) } }
  }
}

/** The engine fields of `actor` no place takes and none hides: Engine (advanced) draws them. */
export function unplacedFields(
  schema: EngineSchema,
  actor: Actor,
  world: WorldFacts = worldFacts(schema),
): PlacedFields[] {
  const targets = targetsOf(actor, world)
  // Read off the schema, the targets and the machine alone: keyed by them, under a name no field
  // takes.
  const machine = machineOf(actor)
  const named = targets.map(target => ({ target, names: ['(unplaced)', machine] }))
  return heldGroups(schema, named, () =>
    targets.flatMap(target => {
      const placed = new Set(RULES[target].flatMap(rule => rule.fields))
      const hidden = hiddenOf(schema, actor, target)
      const rest = Object.entries(schema.objects[CLASS_OF[target]]).filter(
        ([name]) => !placed.has(name) && !hidden(name),
      )
      return rest.length ? [{ target, fields: Object.fromEntries(rest) }] : []
    }),
  )
}

/** Every field a rule places, by target: what a test holds against the schema. */
export const placedNames = (target: EngineTarget) => RULES[target].flatMap(rule => rule.fields)
export const hiddenNames = (target: EngineTarget) => [...HIDDEN[target]]
/**
 * The fields of the rules that wait on a part of the sky without being the sky's (`Rule.module`):
 * none. Such a row would be drawn while the project switches the sky off, waiting on a part no
 * surface turns on then.
 */
export const skyWaitingNames = (target: EngineTarget) =>
  RULES[target]
    .filter(rule => rule.module !== 'sky' && rule.needs?.some(one => 'parts' in one.need))
    .flatMap(rule => rule.fields)
