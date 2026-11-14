import { lightActor, meshActor, SHAPE_SIZES } from '@/model/factory'
import {
  CAMERA_PROJECTIONS,
  FOCUS_METHODS,
  JOINT_KINDS,
  LENS_BOUNDS,
  LIGHTS,
  MATERIAL_KINDS,
  SHADING_MODELS,
  TILES_PER_METRE,
  TRIGGER_SHAPES,
  UV_MODES,
  UV_ROTATION,
  type CameraActor,
  type ConstraintActor,
  type LightActor,
  type MaterialDesc,
  type MeshActor,
  type TriggerActor,
} from '@/model/level'
import {
  kindOf,
  kindReads,
  SURFACE_UNSET,
  PHYSICAL_FIELDS,
  shadingReads,
} from '@/runtime/materialParams'
import {
  aspectOf,
  DEFAULT_SENSOR_PRESET,
  FOCUS_DISTANCE,
  fovOf,
  LENS_DEFAULTS,
  ORTHO_HEIGHT,
  presetOf,
  SENSOR_PRESETS,
  SENSORS,
  sensorOf,
  WIDESCREEN,
} from '@/runtime/lens'
import { uvPlacement } from '@/runtime/uvTiling'
import type { FieldValue, PropertyField, PropertySpec } from '@shared/domain/propertySpec'

/**
 * The editor's actors read as lists of fields, in the studio's `propertyFields` way: each field
 * with the control that draws it and the value a fresh actor holds, which is what its reset puts
 * back. Labels are `inspector.fields.<name>`, explanations `inspector.fieldHints.<name>`.
 */

const SIZE: PropertySpec = { control: 'number', min: 0.001, step: 0.1 }
const COLOR: PropertySpec = { control: 'color' }
const UNIT: PropertySpec = { control: 'slider', min: 0, max: 1, step: 0.01 }

const SIZE_SPECS: Record<string, PropertySpec> = {
  radiusTop: { control: 'number', min: 0, step: 0.1 },
  radiusBottom: { control: 'number', min: 0, step: 0.1 },
  height: { control: 'number', min: 0.001, step: 0.05 },
}

export function geometryFields(actor: MeshActor): PropertyField[] {
  const fresh = SHAPE_SIZES[actor.shape]
  return Object.entries(actor.size).map(([name, value]) => ({
    name,
    value,
    spec: SIZE_SPECS[name] ?? SIZE,
    fallback: fresh[name],
  }))
}

/** What a material leaves unset reads as what the engine draws then (`materialParams.ts`). */
const MATERIAL_UNSET: Record<string, FieldValue> = {
  kind: 'standard',
  shadingModel: 'defaultLit',
  ...SURFACE_UNSET,
}

const MATERIAL_SPECS: Record<string, PropertySpec> = {
  kind: { control: 'choice', options: MATERIAL_KINDS, labelPrefix: 'details.materialKinds.' },
  shadingModel: {
    control: 'choice',
    options: SHADING_MODELS,
    labelPrefix: 'details.shadingModels.',
  },
  subsurfaceColor: COLOR,
  subsurfaceOpacity: UNIT,
  irisMask: UNIT,
  irisDistance: UNIT,
  color: COLOR,
  roughness: UNIT,
  metalness: UNIT,
  shininess: { control: 'number', min: 0, step: 1 },
  emissive: COLOR,
  emissiveIntensity: { control: 'number', min: 0, step: 0.1 },
  opacity: UNIT,
  transmission: UNIT,
  ior: { control: 'slider', min: 1, max: 3, step: 0.01 },
  thickness: { control: 'number', min: 0, step: 0.01 },
  clearcoat: UNIT,
  clearcoatRoughness: UNIT,
  sheen: UNIT,
  sheenColor: COLOR,
  sheenRoughness: UNIT,
  specularIntensity: UNIT,
}

/**
 * Black gives off nothing at any intensity, its map included: the engine multiplies the three
 * (`surfaceRecord.ts` `factors`, `shadeWgsl.ts` `emissive*=`).
 */
const givesOff = (material: MaterialDesc) =>
  (material.emissive ?? '#000000').toLowerCase() !== '#000000'

/** The fields of a material its kind reads, the most touched first. */
function materialFieldNames(material: MaterialDesc): string[] {
  const kind = kindOf(material)
  const reads = kindReads(kind)
  const model = shadingReads(reads.shading ? material.shadingModel : undefined)
  return [
    'kind',
    'color',
    ...(reads.metalRough ? ['roughness', 'metalness'] : []),
    ...(reads.shininess ? ['shininess'] : []),
    'opacity',
    ...(reads.emission ? ['emissive', 'emissiveIntensity'] : []),
    ...(reads.shading ? ['shadingModel'] : []),
    ...(model.subsurfaceColor ? ['subsurfaceColor'] : []),
    ...(model.subsurfaceOpacity ? ['subsurfaceOpacity'] : []),
    ...(model.iris ? ['irisMask', 'irisDistance'] : []),
    // Wireframe, and the facets of a shape: what a drawn surface can show of itself. Facets are a
    // matter of normals, which an unlit surface never reads (`surfaceRecord.ts`, `lit`).
    ...(kind === 'shadow' ? [] : ['wireframe']),
    ...(kind === 'shadow' || !reads.lit ? [] : ['flatShading']),
  ]
}

const WEARS_VARNISH: ReadonlySet<string> = new Set([
  'clearcoatRoughness',
  'clearcoatMap',
  'clearcoatRoughnessMap',
  'clearcoatNormalMap',
])
const WEARS_CLOTH: ReadonlySet<string> = new Set([
  'sheenColor',
  'sheenRoughness',
  'sheenColorMap',
  'sheenRoughnessMap',
])

/**
 * The sentence a row waits on, where another row of the material holds it back:
 * - the bend and the depth are read by the transmissive layer alone (`materialRecord.ts`
 *   `writeVolumeTerms`, `transmitStagesWgsl.ts`);
 * - a varnish's roughness and maps need a varnish (`physicalLobes.ts`);
 * - the cloth gives way to a transmission or a varnish, the surface's model being one of them
 *   (`surfaceRecord.ts` `cloth`), and its maps are read only while it is on;
 * - a map multiplies its factor, so a factor of 0 leaves nothing to paint (`ormWgsl.ts`,
 *   `shadeWgsl.ts` `emissive*=`);
 * - the specular map is read only where a specular is declared (`surfaceRecord.ts` `slots`).
 */
export function materialWaitsOn(material: MaterialDesc, name: string): string | undefined {
  const passes = (material.transmission ?? 0) > 0
  const varnished = (material.clearcoat ?? 0) > 0
  const cloth = !passes && !varnished
  if ((name === 'emissiveIntensity' || name === 'emissiveMap') && !givesOff(material))
    return 'details.needs.say.emissiveColor'
  if (name === 'emissiveMap' && material.emissiveIntensity === 0)
    return 'details.needs.say.emissiveStrengthFirst'
  if ((name === 'ior' || name === 'thickness') && !passes)
    return 'details.needs.say.transmissionFirst'
  if (WEARS_VARNISH.has(name) && !varnished) return 'details.needs.say.clearcoatFirst'
  if (name === 'sheen' || WEARS_CLOTH.has(name)) {
    if (!cloth) return 'details.needs.say.noVarnishNorGlass'
    if (name !== 'sheen' && !((material.sheen ?? 0) > 0)) return 'details.needs.say.sheenFirst'
  }
  if (name === 'metalnessMap' && material.metalness === 0) return 'details.needs.say.metalnessFirst'
  if (name === 'roughnessMap' && material.roughness === 0) return 'details.needs.say.roughnessFirst'
  if (name === 'specularIntensityMap' && material.specularIntensity === undefined)
    return 'details.needs.say.specularFirst'
  return undefined
}

/** A new mesh's material, what a field resets to: one for every row of every step of a scrub. */
const FRESH_MATERIAL = meshActor('box', '').material

function fieldsOf(material: MaterialDesc, names: readonly string[]): PropertyField[] {
  return names.map(name => {
    const blocked = materialWaitsOn(material, name)
    return {
      name,
      value: valueOf(material, name) ?? MATERIAL_UNSET[name] ?? '',
      spec: MATERIAL_SPECS[name],
      fallback: valueOf(FRESH_MATERIAL, name) ?? MATERIAL_UNSET[name],
      ...(blocked ? { blocked } : undefined),
    }
  })
}

export const materialFields = (material: MaterialDesc): PropertyField[] =>
  fieldsOf(material, materialFieldNames(material))

export const physicalFields = (material: MaterialDesc): PropertyField[] =>
  fieldsOf(material, PHYSICAL_FIELDS)

/**
 * Where a material's maps go: the mode, then only what it reads (`runtime/uvTiling.ts`). Each reads
 * what a scene without these fields draws: the density once a metre, no slide, no turn.
 */
export function placementFields(material: MaterialDesc): PropertyField[] {
  const placement = uvPlacement(material)
  const slide: PropertySpec = { control: 'number', step: 0.01 }
  const density: PropertySpec = { control: 'number', ...TILES_PER_METRE }
  return [
    {
      name: 'uvMode',
      value: placement.mode,
      spec: { control: 'choice', options: UV_MODES, labelPrefix: 'details.uvModes.' },
      fallback: 'stretch',
    },
    ...(placement.mode === 'stretch'
      ? []
      : [{ name: 'tilesPerMetre', value: placement.tiles, spec: density, fallback: 1 }]),
    { name: 'uvOffsetU', value: placement.offsetU, spec: slide, fallback: 0 },
    { name: 'uvOffsetV', value: placement.offsetV, spec: slide, fallback: 0 },
    {
      name: 'uvRotation',
      value: placement.rotation,
      spec: { control: 'number', ...UV_ROTATION },
      fallback: 0,
    },
  ]
}

/** The placement fields whose zero is no field at all: a slide or a turn given back. */
const ZERO_CLEARS_PLACEMENT = new Set(['uvOffsetU', 'uvOffsetV', 'uvRotation'])

/** A material field as the editor writes it back: no slide and no turn leave the document as it was. */
export function materialValue(name: string, value: FieldValue): FieldValue | undefined {
  return ZERO_CLEARS_PLACEMENT.has(name) && value === 0 ? undefined : value
}

/**
 * Bounded so the slider stays usable, by the unit the intensity is in (common UI ranges): a sun
 * in lux, a lamp in its `intensityUnits` — the engine's unitless scale counts 625 to a candela.
 */
const INTENSITY_RANGES: Record<string, { max: number; step: number }> = {
  lux: { max: 20, step: 0.1 },
  candelas: { max: 100, step: 0.1 },
  lumens: { max: 2000, step: 1 },
  nits: { max: 100000, step: 10 },
  // Each notch doubles the light: 12 is 4096 candelas, where the candelas above stop at 100.
  ev: { max: 12, step: 0.1 },
  unitless: { max: 20000, step: 10 },
}
/** An ambient or sky light's scale, which has no unit. */
const UNITLESS_LIGHT = { max: 10, step: 0.1 }

/** The key each unit's label and hint are read under: the unit rides in the label. */
const INTENSITY_WORDS: Record<string, string> = {
  lux: 'intensityLux',
  candelas: 'intensityCandelas',
  lumens: 'intensityLumens',
  nits: 'intensityNits',
  ev: 'intensityEv',
}

/** Every key a field's `words` may name here, which the guard composes. */
export const FIELD_WORDS = [
  'lightColor',
  ...Object.values(INTENSITY_WORDS),
  ...['Turn', 'Length'].flatMap(unit => [
    `limitMin${unit}`,
    `limitMax${unit}`,
    `motorSpeed${unit}`,
    `motorPosition${unit}`,
    `motorForce${unit}`,
  ]),
]

/** `lightRecord.ts`: a bulb falling off by its own exponent reads a bare brightness, in no unit. */
const fallsOffAsInverseSquare = (actor: LightActor) =>
  actor.light === 'rectArea' || actor.engine?.light?.inverseSquared !== false

/** The unit a light's intensity is in: lux for the sun, the lamp's own, none for the others. */
function intensityUnitOf(actor: LightActor): string {
  if (actor.light === 'directional') return 'lux'
  if (!isLocalLight(actor.light)) return 'none'
  if (!fallsOffAsInverseSquare(actor)) return 'none'
  const unit = actor.engine?.light?.intensityUnits
  return typeof unit === 'string' ? unit : 'unitless'
}

const intensityOf = (actor: LightActor): PropertySpec => ({
  control: 'slider',
  min: 0,
  ...(INTENSITY_RANGES[intensityUnitOf(actor)] ?? UNITLESS_LIGHT),
})

/** The lights that stand somewhere and reach so far: the local lights. */
const isLocalLight = (light: LightActor['light']) =>
  light === 'point' || light === 'spot' || light === 'rectArea'

export function lightFields(actor: LightActor): PropertyField[] {
  const fresh = lightActor(actor.light, '')
  const fields: PropertyField[] = [
    {
      name: 'light',
      value: actor.light,
      spec: { control: 'choice', options: LIGHTS, labelPrefix: 'details.lights.' },
    },
    { name: 'color', words: 'lightColor', value: actor.color, spec: COLOR, fallback: fresh.color },
    {
      name: 'intensity',
      words: INTENSITY_WORDS[intensityUnitOf(actor)],
      value: actor.intensity,
      spec: intensityOf(actor),
      fallback: fresh.intensity,
    },
  ]
  if (isLocalLight(actor.light))
    fields.push({
      name: 'distance',
      value: actor.distance ?? 0,
      spec: { control: 'number', min: 0, step: 0.5 },
      fallback: fresh.distance,
    })
  if (actor.light === 'spot') {
    const outer = actor.angle ?? 30
    // What the build reads where none is set; past the opening it holds the opening (`build.ts`).
    const inner = Math.round(outer * 0.6 * 10) / 10
    fields.push(
      {
        name: 'angle',
        value: outer,
        spec: { control: 'slider', min: 1, max: 89, step: 1 },
        fallback: fresh.angle,
      },
      {
        name: 'innerAngle',
        value: actor.innerAngle ?? inner,
        spec: { control: 'slider', min: 0, max: outer, step: 1 },
        fallback: inner,
      },
    )
  }
  return fields
}

/** The camera's settings in order: the projection, then its field or its height. */
export function cameraFields(actor: CameraActor): PropertyField[] {
  const projection = actor.projection ?? 'perspective'
  // A lens works the field and a kept shape out itself (`lens.ts`): shown as it gives them, greyed.
  const lens = actor.focalLength !== undefined
  return [
    {
      name: 'projection',
      value: projection,
      spec: {
        control: 'choice',
        options: CAMERA_PROJECTIONS,
        labelPrefix: 'details.cameraProjections.',
      },
      fallback: 'perspective',
    },
    projection === 'perspective'
      ? // Bounded by the level schema (10–150), inside the studio's 1–170.
        {
          name: 'fov',
          value: lens ? Math.round(fovOf(actor) * 100) / 100 : actor.fov,
          spec: { control: 'slider', min: 10, max: 150, step: 1 },
          fallback: 60,
          ...(lens ? { blocked: 'details.needs.say.lensFov' } : {}),
        }
      : {
          name: 'orthoHeight',
          value: actor.orthoHeight ?? ORTHO_HEIGHT,
          spec: { control: 'number', min: 0.01, step: 0.5 },
          fallback: ORTHO_HEIGHT,
        },
    // Never zero: a near plane at the eye leaves the depth buffer no range to sort with.
    {
      name: 'near',
      value: actor.near ?? 0.1,
      spec: { control: 'number', min: 0.001, step: 0.01 },
      fallback: 0.1,
    },
    {
      name: 'far',
      value: actor.far ?? 2000,
      spec: { control: 'number', min: 0.002, step: 10 },
      fallback: 2000,
    },
    {
      name: 'zoom',
      value: actor.zoom ?? 1,
      spec: { control: 'number', min: 0.01, step: 0.1 },
      fallback: 1,
    },
    {
      name: 'overscan',
      value: actor.overscan ?? 0,
      spec: { control: 'slider', min: 0, max: 1, step: 0.01 },
      fallback: 0,
    },
    { name: 'constrainAspectRatio', value: actor.constrainAspectRatio ?? false, fallback: false },
    {
      name: 'aspectRatio',
      value: lens ? Math.round(aspectOf(actor) * 1000) / 1000 : (actor.aspectRatio ?? WIDESCREEN),
      spec: { control: 'number', min: 0.1, step: 0.01 },
      fallback: WIDESCREEN,
      // The picture takes the shape it is drawn over until it keeps its own; with a lens, the
      // sensor's.
      ...(!actor.constrainAspectRatio
        ? { blocked: 'details.needs.say.constrainFirst' }
        : lens
          ? { blocked: 'details.needs.say.lensShape' }
          : {}),
    },
    { name: 'main', value: actor.main, fallback: false },
  ]
}

/** The sensor row's word for a size no preset has. */
const CUSTOM_SENSOR = 'custom'
/** The sensor row's choices: the presets, then a size of its own. */
export const SENSOR_CHOICES: readonly string[] = [...SENSOR_PRESETS, CUSTOM_SENSOR]
const SENSOR_SIZE: PropertySpec = { control: 'number', min: 1, step: 0.01 }

/**
 * A cine camera's lens, as the reference lists its lens and filmback: the focal length (empty,
 * the field of view rules), the sensor by preset and by size, and the f-stop and blades its focus
 * blurs with.
 */
export function cameraLensFields(actor: CameraActor): PropertyField[] {
  const sensor = sensorOf(actor)
  const focuses = (actor.focusMethod ?? 'none') !== 'none'
  // The sensor shapes the picture through a lens, the depth of field through a focus.
  const unused =
    actor.focalLength === undefined && !focuses ? { blocked: 'details.needs.say.sensorUnused' } : {}
  const unfocused = focuses ? {} : { blocked: 'details.needs.say.focusFirst' }
  return [
    {
      name: 'focalLength',
      value: actor.focalLength ?? LENS_DEFAULTS.focalLength,
      spec: { control: 'number', ...LENS_BOUNDS.focalLength, step: 1 },
      optional: true,
      ...(actor.focalLength === undefined ? { unset: true } : {}),
    },
    {
      name: 'sensorPreset',
      value: presetOf(sensor) ?? CUSTOM_SENSOR,
      spec: { control: 'choice', options: SENSOR_CHOICES, labelPrefix: 'details.sensorPresets.' },
      fallback: DEFAULT_SENSOR_PRESET,
      ...unused,
    },
    {
      name: 'sensorWidth',
      value: sensor.width,
      spec: SENSOR_SIZE,
      fallback: SENSORS[DEFAULT_SENSOR_PRESET].width,
      ...unused,
    },
    {
      name: 'sensorHeight',
      value: sensor.height,
      spec: SENSOR_SIZE,
      fallback: SENSORS[DEFAULT_SENSOR_PRESET].height,
      ...unused,
    },
    {
      name: 'aperture',
      value: actor.aperture ?? LENS_DEFAULTS.aperture,
      spec: { control: 'slider', ...LENS_BOUNDS.aperture, step: 0.1 },
      fallback: LENS_DEFAULTS.aperture,
      ...unfocused,
    },
    {
      name: 'bladeCount',
      value: actor.bladeCount ?? LENS_DEFAULTS.bladeCount,
      spec: { control: 'slider', ...LENS_BOUNDS.bladeCount, step: 1 },
      fallback: LENS_DEFAULTS.bladeCount,
      ...unfocused,
    },
  ]
}

/**
 * What a write of the lens rows patches on the camera: a preset is the sensor's two sizes (the
 * focal length kept, the picture changing, as the reference's), the custom word nothing; the
 * other rows their own field.
 */
export function cameraLensPatch(values: Record<string, FieldValue>): Record<string, unknown> {
  const { sensorPreset, ...rest } = values
  const preset = SENSOR_PRESETS.find(name => name === sensorPreset)
  if (!preset) return rest
  const { width, height } = SENSORS[preset]
  return { ...rest, sensorWidth: width, sensorHeight: height }
}

/**
 * How a camera keeps a distance in focus, as the reference's focus settings: the method, the
 * distance a manual focus holds, how fast a change eases; the tracked actor and the point on it
 * are the section's own rows, which list the scene's actors.
 */
export function cameraFocusFields(actor: CameraActor): PropertyField[] {
  const method = actor.focusMethod ?? 'none'
  return [
    {
      name: 'focusMethod',
      value: method,
      spec: { control: 'choice', options: FOCUS_METHODS, labelPrefix: 'details.focusMethods.' },
      fallback: 'none',
    },
    {
      name: 'focusDistance',
      value: actor.focusDistance ?? FOCUS_DISTANCE,
      spec: { control: 'number', ...LENS_BOUNDS.focusDistance, step: 0.1 },
      fallback: FOCUS_DISTANCE,
      ...(method === 'manual' ? {} : { blocked: 'details.needs.say.focusManual' }),
    },
    {
      name: 'focusSmoothing',
      value: actor.focusSmoothing ?? 0,
      spec: { control: 'number', min: 0, step: 0.5 },
      fallback: 0,
      ...(method === 'none' ? { blocked: 'details.needs.say.focusFirst' } : {}),
    },
  ]
}

function valueOf(record: Record<string, unknown>, name: string): FieldValue | undefined {
  const value = record[name]
  return typeof value === 'number' || typeof value === 'string' || typeof value === 'boolean'
    ? value
    : undefined
}

const TRIGGER_SIZE: PropertySpec = { control: 'number', min: 0.01, step: 0.1 }

/** The trigger box, sphere and capsule: the shape, then the sizes it reads. */
export function triggerFields(actor: TriggerActor): PropertyField[] {
  const shape = actor.shape ?? 'box'
  const fields: PropertyField[] = [
    {
      name: 'shape',
      value: shape,
      spec: { control: 'choice', options: TRIGGER_SHAPES, labelPrefix: 'details.triggerShapes.' },
      fallback: 'box',
    },
  ]
  if (shape === 'box')
    fields.push({
      name: 'extent',
      value: actor.extent,
      spec: { control: 'vector3', step: 0.1 },
      fallback: [1, 1, 1],
    })
  else fields.push({ name: 'radius', value: actor.radius ?? 1, spec: TRIGGER_SIZE, fallback: 1 })
  if (shape === 'capsule')
    fields.push({
      name: 'halfHeight',
      value: actor.halfHeight ?? 1,
      spec: { control: 'number', min: 0, step: 0.1 },
      fallback: 1,
    })
  return fields
}

/** A joint's motor: none, driven to a velocity, or to a position (`JointMotor.mode`). */
export const JOINT_MOTORS = ['none', 'velocity', 'position']

/** What each joint reads (`joint.*`): its limits, a spring past them, a motor, a torque to break. */
export function jointReads(joint: ConstraintActor['joint']) {
  return {
    limits: ['hinge', 'slider', 'distance', 'swingTwist'].includes(joint),
    swing: joint === 'cone' || joint === 'swingTwist',
    axes: joint === 'sixDof',
    spring: ['hinge', 'slider', 'distance', 'sixDof'].includes(joint),
    motor: ['hinge', 'slider', 'swingTwist', 'sixDof'].includes(joint),
    breakTorque: joint !== 'point' && joint !== 'distance',
    /** Degrees, where the others are metres. */
    turns: joint === 'hinge' || joint === 'swingTwist',
  }
}

/** The constraint fields an optional number left at 0 clears: no spring, no bound, never breaks. */
const ZERO_CLEARS = new Set(['springFrequency', 'motorMaxForce', 'breakForce', 'breakTorque'])

/** A constraint field as the editor writes it back. */
export function constraintValue(name: string, value: FieldValue): FieldValue | undefined {
  return ZERO_CLEARS.has(name) && value === 0 ? undefined : value
}

/** The physics constraint: the joint, its limits, spring, motor and break, by what it reads. */
export function constraintFields(actor: ConstraintActor): PropertyField[] {
  const reads = jointReads(actor.joint)
  const angle: PropertySpec = { control: 'slider', min: -180, max: 180, step: 1 }
  const length: PropertySpec = { control: 'number', step: 0.05 }
  const positive: PropertySpec = { control: 'number', min: 0, step: 1 }
  const fields: PropertyField[] = [
    {
      name: 'joint',
      value: actor.joint,
      spec: { control: 'choice', options: JOINT_KINDS, labelPrefix: 'details.jointKinds.' },
      fallback: 'hinge',
    },
  ]
  // A joint's numbers are in its own unit: read under the words that name it.
  const unit = actor.joint === 'sixDof' ? '' : reads.turns ? 'Turn' : 'Length'
  if (reads.limits)
    fields.push(
      {
        name: 'limitMin',
        words: `limitMin${unit}`,
        value: actor.limitMin ?? 0,
        spec: reads.turns ? angle : length,
      },
      {
        name: 'limitMax',
        words: `limitMax${unit}`,
        value: actor.limitMax ?? 0,
        spec: reads.turns ? angle : length,
      },
    )
  if (reads.swing)
    fields.push({
      name: 'swing',
      value: actor.swing ?? 180,
      spec: { control: 'slider', min: 0, max: 180, step: 1 },
      fallback: 180,
    })
  // `runtime/joints.ts:42`: a damping without a spring is never sent.
  if (reads.spring)
    fields.push(
      { name: 'springFrequency', value: actor.springFrequency ?? 0, spec: positive, fallback: 0 },
      {
        name: 'springDamping',
        value: actor.springDamping ?? 0,
        spec: UNIT,
        fallback: 0,
        ...((actor.springFrequency ?? 0) > 0
          ? undefined
          : { blocked: 'details.needs.say.springFirst' }),
      },
    )
  if (reads.motor) {
    fields.push({
      name: 'motor',
      value: actor.motor ?? 'none',
      spec: { control: 'choice', options: JOINT_MOTORS, labelPrefix: 'details.jointMotors.' },
      fallback: 'none',
    })
    if (actor.motor && actor.motor !== 'none')
      fields.push(
        {
          name: 'motorTarget',
          words: unit && `motor${actor.motor === 'velocity' ? 'Speed' : 'Position'}${unit}`,
          value: actor.motorTarget ?? 0,
          spec: length,
          fallback: 0,
        },
        {
          name: 'motorMaxForce',
          words: unit && `motorForce${unit}`,
          value: actor.motorMaxForce ?? 0,
          spec: positive,
          fallback: 0,
        },
      )
  }
  fields.push({ name: 'breakForce', value: actor.breakForce ?? 0, spec: positive, fallback: 0 })
  if (reads.breakTorque)
    fields.push({ name: 'breakTorque', value: actor.breakTorque ?? 0, spec: positive, fallback: 0 })
  return fields
}
