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

/** A point of a curve over the loop: `t` the share of the loop, `value` a multiplier. */
export { CurvePoint }

/** How the emitter's life loops. */
export const LoopBehavior = z.enum(['infinite', 'multiple', 'once'])
export type LoopBehavior = z.infer<typeof LoopBehavior>
export const LOOP_BEHAVIORS = LoopBehavior.options

const ParticleBlend = z.enum(['additive', 'premultiplied'])
export const PARTICLE_BLENDS = ParticleBlend.options

/** The engine's translucency passes a pool may be drawn in (`ParticlePoolSpec.translucencyPass`). */
const ParticlePass = z.enum(['afterDepthOfField', 'beforeDepthOfField', 'afterMotionBlur'])
export const PARTICLE_PASSES = ParticlePass.options

const EmitterStateModule = z.object({
  type: z.literal('emitterState'),
  ...ModuleBase,
  loop: LoopBehavior,
  loopCount: z.number().int().min(1).describe('multiple: how many loops'),
  loopDuration: Positive.describe('Seconds one loop lasts'),
  loopDelay: Seconds.describe('Seconds waited before each loop'),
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

/** The shapes the editor spreads an emitter's birthplaces over. */
const LocationShape = z.enum(['box', 'sphere'])
export const LOCATION_SHAPES = LocationShape.options

/**
 * Where particles are born, as the engine allows it: a pool is born at its origin alone, so the
 * emitter is spread over `points` pools at seeded places inside the shape, each with its share of
 * the rate, the bursts and the capacity.
 */
const ShapeLocationModule = z.object({
  type: z.literal('shapeLocation'),
  ...ModuleBase,
  shape: LocationShape,
  boxSize: Vec3.describe('box: its full size, metres, in the actor’s frame'),
  sphereRadius: Positive.describe('sphere: metres'),
  points: z.number().int().min(1).max(64).describe('Places the emitter is born from'),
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

const SpriteRendererModule = z.object({
  type: z.literal('spriteRenderer'),
  ...ModuleBase,
  blend: ParticleBlend.describe('additive: light, any order (fire); premultiplied: covers (smoke)'),
  softness: Positive.describe('Metres over which a particle fades before the surface behind it'),
  pass: ParticlePass,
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
  ColorOverLifeModule,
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
  // The engine fades once, linearly, per pool.
  colorOverLife: { stage: 'particleUpdate', unique: true, required: false },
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
  'colorOverLife',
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
  colorOverLife: { endColor: 'color', endOpacity: 'float' },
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
        points: 16,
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
    case 'colorOverLife':
      return { type, enabled: true, endColor: '#ffffff', endOpacity: 0 }
    case 'spriteRenderer':
      return { type, enabled: true, blend: 'additive', softness: 0.1, pass: 'afterDepthOfField' }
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
