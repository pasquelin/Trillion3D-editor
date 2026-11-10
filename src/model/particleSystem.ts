import { z } from 'zod'
import { DEFAULT_ROLE_PATHS } from '@shared/domain/folderRole'
import { CurvePoint } from './curve'
import { Color, Vec3 } from './level'

/**
 * A particle system as the engine can play it: a project file holding emitters, each one engine
 * pool (`world.particles.add`), and the user parameters gameplay sets. An emitter is a stack of
 * modules, limited to the modules the engine runs: a module the engine cannot play has no type
 * here, so no form ever shows a control that does nothing (the particles audit in `docs/fr/`).
 *
 * Units: metres, seconds, degrees. Colours are `#rrggbb` (sRGB), opacities 0 to 1.
 */

export const PARTICLE_SYSTEM_EXTENSION = '.particles.json'
const FORMAT = 'trillion3d.particles'

/**
 * Where the `effects` role starts, the editor's own: a new system goes to that role's folder, and
 * a game names a system by its bare name here.
 */
export const EFFECTS_FOLDER = DEFAULT_ROLE_PATHS.effects

/** The types of user parameter the module inputs read. */
export const ParticleParameterType = z.enum(['float', 'vector', 'color'])
export type ParticleParameterType = z.infer<typeof ParticleParameterType>
export const PARTICLE_PARAMETER_TYPES = ParticleParameterType.options

const ParameterName = z
  .string()
  .regex(/^[A-Za-z_][A-Za-z0-9_]*$/, 'a parameter name is a letter or _, then letters, digits, _')

/** A value a user parameter or an actor's override holds: a float, a vector or a colour. */
export const ParticleValue = z.union([z.number(), Vec3, Color])
export type ParticleValue = z.infer<typeof ParticleValue>

/** A user parameter: a value gameplay sets, which module inputs are linked to. */
export const ParticleParameter = z.discriminatedUnion('type', [
  z.object({ name: ParameterName, type: z.literal('float'), value: z.number() }),
  z.object({ name: ParameterName, type: z.literal('vector'), value: Vec3 }),
  z.object({ name: ParameterName, type: z.literal('color'), value: Color }),
])
export type ParticleParameter = z.infer<typeof ParticleParameter>

/** Module inputs linked to user parameters, by input name: each reads its parameter’s value. */
const Links = z
  .record(z.string(), ParameterName)
  .optional()
  .describe('Input name → user parameter name: the input reads the parameter instead of its value')

const ModuleBase = { enabled: z.boolean(), links: Links }

const Seconds = z.number().min(0)
const Positive = z.number().positive()
const Share = z.number().min(0).max(1)

/** How the emitter's life loops. */
export const LoopBehavior = z.enum(['infinite', 'multiple', 'once'])
export type LoopBehavior = z.infer<typeof LoopBehavior>
export const LOOP_BEHAVIORS = LoopBehavior.options

const ParticleBlend = z.enum(['additive', 'premultiplied'])
export const PARTICLE_BLENDS = ParticleBlend.options

/** The engine's translucency passes a pool may be drawn in (`ParticlePoolSpec.translucencyPass`). */
const ParticlePass = z.enum(['afterDepthOfField', 'beforeDepthOfField', 'afterMotionBlur'])
export const PARTICLE_PASSES = ParticlePass.options

/** The world's effects quality levels (`world.quality`, its effects group), lowest first; a test
 *  holds them to the engine's (`schema.quality.presets`). */
const EffectsLevel = z.enum(['smooth', 'balanced', 'fine', 'max', 'cinematic'])
export type EffectsLevel = z.infer<typeof EffectsLevel>
export const EFFECTS_LEVELS = EffectsLevel.options
/** The emitter field holding its share of spawns at `level`: `smoothShare`, … */
export const shareField = (level: EffectsLevel): `${EffectsLevel}Share` => `${level}Share`

/**
 * The share of its rate and bursts an emitter spawns at each effects quality level, as an emitter's
 * scalability scales its spawn count: 1 all of it, 0 none, a burst one particle at least.
 */
function qualityShares() {
  const share = (level: EffectsLevel) =>
    Share.default(1).describe(
      `The share of its rate and bursts spawned at the ${level} effects quality; 1 by default`,
    )
  return {
    smoothShare: share('smooth'),
    balancedShare: share('balanced'),
    fineShare: share('fine'),
    maxShare: share('max'),
    cinematicShare: share('cinematic'),
  }
}

const EmitterStateModule = z.object({
  type: z.literal('emitterState'),
  ...ModuleBase,
  loop: LoopBehavior,
  loopCount: z.number().int().min(1).describe('multiple: how many loops'),
  loopDuration: Positive.describe('Seconds one loop lasts'),
  loopDelay: Seconds.describe('Seconds waited before each loop'),
  warmup: Seconds.default(0).describe(
    'Seconds played at once when it starts, so smoke or clouds are formed from the first frame',
  ),
  ...qualityShares(),
})

const SpawnRateModule = z.object({
  type: z.literal('spawnRate'),
  ...ModuleBase,
  rate: z.number().min(0).describe('Particles born a second'),
  curve: z
    .array(CurvePoint)
    .optional()
    .describe('The rate multiplied over the loop, linear between points; absent, constant'),
})

const SpawnBurstModule = z.object({
  type: z.literal('spawnBurst'),
  ...ModuleBase,
  time: Seconds.describe('Seconds into the loop'),
  count: z.number().int().min(0).describe('Particles born at once'),
})

const InitializeParticleModule = z.object({
  type: z.literal('initializeParticle'),
  ...ModuleBase,
  lifetimeMin: Positive,
  lifetimeMax: Positive,
  size: Positive.describe('Radius of a particle, metres'),
  color: Color,
  opacity: Share,
  intensity: z.number().min(0).describe('Multiplier of the colour: past 1 it glows under bloom'),
})

/** The shapes particles are born in (the engine's `ParticleShape`). */
const LocationShape = z.enum(['box', 'sphere'])
export const LOCATION_SHAPES = LocationShape.options

/** Where particles are born: anywhere inside the shape, the engine drawing each birthplace. */
const ShapeLocationModule = z.object({
  type: z.literal('shapeLocation'),
  ...ModuleBase,
  shape: LocationShape,
  boxSize: Vec3.describe('box: its full size, metres, in the actor’s frame; 0 or more'),
  sphereRadius: Positive.describe('sphere: metres'),
  offset: Vec3.default([0, 0, 0]).describe('Where the shape’s centre lies, in the actor’s frame'),
})

const AddVelocityInConeModule = z.object({
  type: z.literal('addVelocityInCone'),
  ...ModuleBase,
  direction: Vec3.describe('The cone axis, in the actor’s frame; up by default'),
  angle: z.number().min(0).max(180).describe('Half angle, degrees: 0 a jet, 180 every direction'),
  speedMin: z.number(),
  speedMax: z.number(),
})

const GravityForceModule = z.object({
  type: z.literal('gravityForce'),
  ...ModuleBase,
  gravity: Vec3.describe('m/s², in the world'),
})

const AccelerationForceModule = z.object({
  type: z.literal('accelerationForce'),
  ...ModuleBase,
  acceleration: Vec3.describe('m/s², in the world: wind, buoyancy'),
})

const ColorOverLifeModule = z.object({
  type: z.literal('colorOverLife'),
  ...ModuleBase,
  endColor: Color.describe('Colour at death, reached linearly from the colour at birth'),
  endOpacity: Share,
})

/** How a sprite turns (Sprite Renderer › Alignment). */
const SpriteAlignment = z.enum(['camera', 'velocity'])
export const SPRITE_ALIGNMENTS = SpriteAlignment.options

/** What a pool's particles are drawn as: the engine draws a pool one way (Sprite, Ribbon or Mesh
 *  Renderer). */
const ParticleDrawAs = z.enum(['sprite', 'ribbon', 'mesh'])
export const PARTICLE_DRAW_AS = ParticleDrawAs.options

/** The meshes a particle can be drawn as, made by the editor (`runtime/particles/meshes.ts`). */
const ParticleMeshShape = z.enum(['cube', 'shard', 'gem', 'leaf'])
export type ParticleMeshShape = z.infer<typeof ParticleMeshShape>
export const PARTICLE_MESH_SHAPES = ParticleMeshShape.options

/** How a mesh particle turns: tumbling about an axis drawn at its birth, or along its velocity. */
const ParticleMeshFacing = z.enum(['tumble', 'velocity'])
export const PARTICLE_MESH_FACINGS = ParticleMeshFacing.options

/** The order a pool's particles are drawn in (Sort Mode): as they lie, or the farthest first. */
const ParticleSort = z.enum(['none', 'viewDepth', 'viewDistance'])
export const PARTICLE_SORTS = ParticleSort.options

/** The particles slowed by the air: the share of their velocity lost a second (Drag). */
const DragModule = z.object({
  type: z.literal('drag'),
  ...ModuleBase,
  drag: z.number().min(0).describe('The share of its velocity a particle loses a second'),
})

/** Air the particles take the velocity of (Wind Force). */
const WindForceModule = z.object({
  type: z.literal('windForce'),
  ...ModuleBase,
  velocity: Vec3.describe("The air's velocity, m/s, in the world"),
  resistance: z.number().min(0).describe('The share of the difference closed a second'),
})

/** Eddies that swirl the particles without gathering them (Curl Noise Force). */
const CurlNoiseForceModule = z.object({
  type: z.literal('curlNoiseForce'),
  ...ModuleBase,
  strength: z.number().describe('m/s² at its strongest'),
  frequency: Positive.describe('Eddies a metre: their size is its inverse'),
  pan: Vec3.describe('m/s the field drifts by, in the world'),
})

/** A point the particles fall toward (Point Attraction Force). */
const PointAttractionForceModule = z.object({
  type: z.literal('pointAttractionForce'),
  ...ModuleBase,
  position: Vec3.describe("Its place, metres, in the actor's frame"),
  strength: z.number().describe('m/s² toward it; below 0, away'),
  radius: z.number().min(0).describe('Beyond it no pull, metres; 0 pulls at any distance'),
  killRadius: z.number().min(0).describe('A particle nearer than this dies, metres'),
})

/** A whirl about an axis (Vortex Velocity). */
const VortexVelocityModule = z.object({
  type: z.literal('vortexVelocity'),
  ...ModuleBase,
  axis: Vec3.describe("The axis, in the actor's frame"),
  turnSpeed: z
    .number()
    .describe('Degrees a second about the axis, counterclockwise looking down it'),
  pull: z.number().describe('m/s² toward the axis; below 0, away'),
})

/** Where a kill volume kills: inside it, or outside it (its Invert). */
const KillRegion = z.enum(['inside', 'outside'])
export const KILL_REGIONS = KillRegion.options

/** A volume the particles die in (Kill Particles in Volume). */
const KillParticlesInVolumeModule = z.object({
  type: z.literal('killParticlesInVolume'),
  ...ModuleBase,
  volumeShape: LocationShape,
  volumeCenter: Vec3.describe("Its centre, metres, in the actor's frame"),
  volumeSize: Vec3.describe('box: its full size, metres; more than 0 on each axis'),
  volumeRadius: Positive.describe('sphere: metres'),
  region: KillRegion.describe('Where they die: inside it, or outside it'),
})

/** What a particle does when it meets the surface the image shows (Collision). */
const ParticleResponse = z.enum(['bounce', 'stop', 'kill'])
export const PARTICLE_RESPONSES = ParticleResponse.options
const CollisionModule = z.object({
  type: z.literal('collision'),
  ...ModuleBase,
  response: ParticleResponse,
  restitution: Share.describe('The share of its speed across the surface it bounces back with'),
  friction: Share.describe('The share of its speed along the surface a bounce takes away'),
  radiusScale: z.number().min(0).describe('Its collision radius over its size'),
})

/** Its size multiplied over its life (Scale Sprite Size): t is the share of the life lived. */
const ScaleSpriteSizeModule = z.object({
  type: z.literal('scaleSpriteSize'),
  ...ModuleBase,
  scale: z
    .array(CurvePoint)
    .min(1)
    .describe('The size multiplied over the life, t 0 at birth to 1 at death, linear between'),
})

const SpriteRendererModule = z.object({
  type: z.literal('spriteRenderer'),
  ...ModuleBase,
  blend: ParticleBlend.describe('additive: light, any order (fire); premultiplied: covers (smoke)'),
  softness: Positive.describe('Metres over which a particle fades before the surface behind it'),
  pass: ParticlePass,
  alignment: SpriteAlignment.default('camera').describe(
    'camera: faces the view; velocity: stretched along its motion (rain, sparks). camera by default',
  ),
  stretch: Seconds.default(0).describe(
    'velocity alignment: seconds of its travel its length takes beside its size; 0 by default',
  ),
  drawAs: ParticleDrawAs.default('sprite').describe(
    'sprite: a disc each; ribbon: one band through the live particles, oldest to newest (a trail, a streamer); mesh: a small mesh each (debris, shards, leaves). sprite by default',
  ),
  meshShape: ParticleMeshShape.default('cube').describe(
    'mesh: the shape each particle is, its size its radius. cube by default',
  ),
  meshFacing: ParticleMeshFacing.default('tumble').describe(
    'mesh: tumble turns it about an axis drawn at its birth; velocity points it along its motion. tumble by default',
  ),
  sort: ParticleSort.default('none').describe(
    'none: drawn as they lie (light, additive); viewDepth or viewDistance: the farthest first, so smoke covers itself as it should. none by default',
  ),
  sortPriority: z
    .number()
    .default(0)
    .describe(
      "The pools' order over their distance: a lower one is drawn behind a higher one wherever each stands (smoke 0 under fire 1). 0 by default",
    ),
})

export const ParticleModule = z.discriminatedUnion('type', [
  EmitterStateModule,
  SpawnRateModule,
  SpawnBurstModule,
  InitializeParticleModule,
  ShapeLocationModule,
  AddVelocityInConeModule,
  GravityForceModule,
  AccelerationForceModule,
  DragModule,
  WindForceModule,
  CurlNoiseForceModule,
  PointAttractionForceModule,
  VortexVelocityModule,
  KillParticlesInVolumeModule,
  CollisionModule,
  ColorOverLifeModule,
  ScaleSpriteSizeModule,
  SpriteRendererModule,
])
export type ParticleModule = z.infer<typeof ParticleModule>
export type ParticleModuleType = ParticleModule['type']
export type ModuleOf<T extends ParticleModuleType> = Extract<ParticleModule, { type: T }>

/** The stack's groups, in the order they run: the emitter, then each particle, then drawing. */
export type ParticleStage = 'emitterUpdate' | 'particleSpawn' | 'particleUpdate' | 'render'
export const PARTICLE_STAGES: readonly ParticleStage[] = [
  'emitterUpdate',
  'particleSpawn',
  'particleUpdate',
  'render',
]

type ModuleFacts = {
  stage: ParticleStage
  /** At most one per emitter. */
  unique: boolean
  /** Every emitter holds one, which can be neither removed nor turned off. */
  required: boolean
}

export const MODULE_FACTS: Record<ParticleModuleType, ModuleFacts> = {
  emitterState: { stage: 'emitterUpdate', unique: true, required: true },
  spawnRate: { stage: 'emitterUpdate', unique: true, required: false },
  spawnBurst: { stage: 'emitterUpdate', unique: false, required: false },
  initializeParticle: { stage: 'particleSpawn', unique: true, required: true },
  shapeLocation: { stage: 'particleSpawn', unique: true, required: false },
  // The engine draws one cone per pool.
  addVelocityInCone: { stage: 'particleSpawn', unique: true, required: false },
  gravityForce: { stage: 'particleUpdate', unique: false, required: false },
  accelerationForce: { stage: 'particleUpdate', unique: false, required: false },
  // The engine holds one of each a pool.
  drag: { stage: 'particleUpdate', unique: true, required: false },
  windForce: { stage: 'particleUpdate', unique: true, required: false },
  curlNoiseForce: { stage: 'particleUpdate', unique: true, required: false },
  pointAttractionForce: { stage: 'particleUpdate', unique: true, required: false },
  vortexVelocity: { stage: 'particleUpdate', unique: true, required: false },
  killParticlesInVolume: { stage: 'particleUpdate', unique: true, required: false },
  collision: { stage: 'particleUpdate', unique: true, required: false },
  // The engine fades once, linearly, per pool.
  colorOverLife: { stage: 'particleUpdate', unique: true, required: false },
  scaleSpriteSize: { stage: 'particleUpdate', unique: true, required: false },
  spriteRenderer: { stage: 'render', unique: true, required: true },
}

/** Every module type, in the stack's order. */
export const MODULE_TYPES: readonly ParticleModuleType[] = [
  'emitterState',
  'spawnRate',
  'spawnBurst',
  'initializeParticle',
  'shapeLocation',
  'addVelocityInCone',
  'gravityForce',
  'accelerationForce',
  'drag',
  'windForce',
  'curlNoiseForce',
  'pointAttractionForce',
  'vortexVelocity',
  'killParticlesInVolume',
  'collision',
  'colorOverLife',
  'scaleSpriteSize',
  'spriteRenderer',
]

/** The inputs a user parameter can feed, by module type, and the parameter type each reads. */
export const LINKABLE: Record<ParticleModuleType, Record<string, ParticleParameterType>> = {
  emitterState: {},
  spawnRate: { rate: 'float' },
  spawnBurst: { count: 'float' },
  initializeParticle: {
    lifetimeMin: 'float',
    lifetimeMax: 'float',
    size: 'float',
    color: 'color',
    opacity: 'float',
    intensity: 'float',
  },
  shapeLocation: {},
  addVelocityInCone: { direction: 'vector', angle: 'float', speedMin: 'float', speedMax: 'float' },
  gravityForce: { gravity: 'vector' },
  accelerationForce: { acceleration: 'vector' },
  drag: { drag: 'float' },
  windForce: { velocity: 'vector', resistance: 'float' },
  curlNoiseForce: { strength: 'float', frequency: 'float' },
  pointAttractionForce: { position: 'vector', strength: 'float' },
  vortexVelocity: { turnSpeed: 'float', pull: 'float' },
  killParticlesInVolume: {},
  collision: {},
  colorOverLife: { endColor: 'color', endOpacity: 'float' },
  scaleSpriteSize: {},
  spriteRenderer: {},
}

/** What a module holds when added: its defaults, in the editor's units. */
export function newModule<T extends ParticleModuleType>(type: T): ModuleOf<T>
export function newModule(type: ParticleModuleType): ParticleModule {
  switch (type) {
    case 'emitterState':
      return {
        type,
        enabled: true,
        loop: 'infinite',
        loopCount: 1,
        loopDuration: 2,
        loopDelay: 0,
        warmup: 0,
        smoothShare: 1,
        balancedShare: 1,
        fineShare: 1,
        maxShare: 1,
        cinematicShare: 1,
      }
    case 'spawnRate':
      return { type, enabled: true, rate: 20 }
    case 'spawnBurst':
      return { type, enabled: true, time: 0, count: 20 }
    case 'initializeParticle':
      return {
        type,
        enabled: true,
        lifetimeMin: 1,
        lifetimeMax: 2,
        size: 0.1,
        color: '#ffffff',
        opacity: 1,
        intensity: 1,
      }
    case 'shapeLocation':
      return {
        type,
        enabled: true,
        shape: 'box',
        boxSize: [2, 0, 2],
        sphereRadius: 1,
        offset: [0, 0, 0],
      }
    case 'addVelocityInCone':
      return {
        type,
        enabled: true,
        direction: [0, 1, 0],
        angle: 15,
        speedMin: 1,
        speedMax: 2,
      }
    case 'gravityForce':
      return { type, enabled: true, gravity: [0, -9.81, 0] }
    case 'accelerationForce':
      return { type, enabled: true, acceleration: [1, 0, 0] }
    case 'drag':
      return { type, enabled: true, drag: 1 }
    case 'windForce':
      return { type, enabled: true, velocity: [2, 0, 0], resistance: 1 }
    case 'curlNoiseForce':
      return { type, enabled: true, strength: 2, frequency: 1, pan: [0, 0, 0] }
    case 'pointAttractionForce':
      return { type, enabled: true, position: [0, 1, 0], strength: 5, radius: 0, killRadius: 0 }
    case 'vortexVelocity':
      return { type, enabled: true, axis: [0, 1, 0], turnSpeed: 90, pull: 0 }
    case 'killParticlesInVolume':
      return {
        type,
        enabled: true,
        volumeShape: 'box',
        volumeCenter: [0, 0, 0],
        volumeSize: [4, 4, 4],
        volumeRadius: 2,
        region: 'outside',
      }
    case 'collision':
      return {
        type,
        enabled: true,
        response: 'bounce',
        restitution: 0.5,
        friction: 0,
        radiusScale: 1,
      }
    case 'colorOverLife':
      return { type, enabled: true, endColor: '#ffffff', endOpacity: 0 }
    case 'scaleSpriteSize':
      return {
        type,
        enabled: true,
        scale: [
          { t: 0, value: 1 },
          { t: 1, value: 2 },
        ],
      }
    case 'spriteRenderer':
      return {
        type,
        enabled: true,
        blend: 'additive',
        softness: 0.1,
        pass: 'afterDepthOfField',
        alignment: 'camera',
        stretch: 0,
        drawAs: 'sprite',
        meshShape: 'cube',
        meshFacing: 'tumble',
        sort: 'none',
        sortPriority: 0,
      }
  }
}

export const ParticleEmitter = z.object({
  id: z.string().min(1),
  name: z.string(),
  enabled: z.boolean(),
  /** The same seed each time; off, a fresh one for every instance. */
  determinism: z.boolean(),
  seed: z.number().int().min(0),
  capacity: z
    .number()
    .int()
    .min(1)
    .max(1_000_000)
    .optional()
    .describe('Particles the pool holds; absent, as many as its rate, lifetime and bursts need'),
  /** The stack, top to bottom; kept in stage order. */
  modules: z.array(ParticleModule),
})
export type ParticleEmitter = z.infer<typeof ParticleEmitter>

export const ParticleSystem = z
  .object({
    format: z.literal(FORMAT),
    version: z.literal(1),
    parameters: z.array(ParticleParameter),
    emitters: z.array(ParticleEmitter),
  })
  .superRefine((system, context) => {
    const names = new Set<string>()
    for (const parameter of system.parameters) {
      if (names.has(parameter.name))
        context.addIssue({ code: 'custom', message: `Two parameters are named ${parameter.name}` })
      names.add(parameter.name)
    }
    for (const emitter of system.emitters)
      for (const problem of stackProblems(emitter))
        context.addIssue({ code: 'custom', message: `${emitter.name}: ${problem}` })
  })
export type ParticleSystem = z.infer<typeof ParticleSystem>

/** Why an emitter's stack is not one the engine can run: a required module missing, one doubled. */
export function stackProblems(emitter: ParticleEmitter): string[] {
  const problems: string[] = []
  for (const type of MODULE_TYPES) {
    const count = emitter.modules.filter(module => module.type === type).length
    if (MODULE_FACTS[type].required && count === 0) problems.push(`no ${type} module`)
    if (MODULE_FACTS[type].unique && count > 1) problems.push(`more than one ${type} module`)
  }
  return problems
}

/** The stack in the order it runs, modules of one type kept in the order they were added. */
export function sortedModules(modules: readonly ParticleModule[]): ParticleModule[] {
  const rank = (module: ParticleModule) => MODULE_TYPES.indexOf(module.type)
  return modules
    .map((module, at) => ({ module, at }))
    .sort((a, b) => rank(a.module) - rank(b.module) || a.at - b.at)
    .map(({ module }) => module)
}

/**
 * What a new emitter starts as: the modules every emitter needs, plus a rate, a cone, a colour
 * over life and a sprite, so it shows something the moment it is added.
 */
export function newEmitter(id: string, name: string): ParticleEmitter {
  return {
    id,
    name,
    enabled: true,
    determinism: true,
    seed: 1,
    modules: [
      newModule('emitterState'),
      newModule('spawnRate'),
      newModule('initializeParticle'),
      newModule('addVelocityInCone'),
      newModule('colorOverLife'),
      newModule('spriteRenderer'),
    ],
  }
}

export const emptyParticleSystem = (emitters: ParticleEmitter[] = []): ParticleSystem => ({
  format: FORMAT,
  version: 1,
  parameters: [],
  emitters,
})

/** A file's contents read as a system, refused with the format's own words. */
export function particleSystemOf(value: unknown): ParticleSystem {
  const parsed = ParticleSystem.safeParse(value)
  if (!parsed.success) throw new Error(z.prettifyError(parsed.error))
  return parsed.data
}
