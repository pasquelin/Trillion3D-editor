import { needChange, needOn, type Need } from '@/features/details/fieldNeeds'
import {
  EFFECTS_LEVELS,
  LINKABLE,
  KILL_REGIONS,
  LOCATION_SHAPES,
  PARTICLE_RESPONSES,
  SPRITE_ALIGNMENTS,
  LOOP_BEHAVIORS,
  MODULE_TYPES,
  newModule,
  PARTICLE_BLENDS,
  PARTICLE_DRAW_AS,
  PARTICLE_MESH_FACINGS,
  PARTICLE_MESH_SHAPES,
  PARTICLE_PASSES,
  PARTICLE_SORTS,
  shareField,
  type ModuleOf,
  type ParticleEmitter,
  type ParticleModule,
  type ParticleParameter,
  type ParticleParameterType,
  type ParticleSystem,
} from '@/model/particleSystem'

/**
 * What the stack draws for each module: its fields, what is touched most first, each with the
 * control that edits it. Labels are `particles.fields.<name>`, explanations
 * `particles.fieldHints.<name>`. A field is left out only where the module's mode or shape has no
 * use for it (a sphere's radius, not a box's size); one whose value cannot change the image as the
 * stack stands is greyed instead, by `fieldWaitsOn`.
 *
 * A step is also what a typed value snaps to: fine enough for the values the models hold.
 */
export type ModuleField =
  | { kind: 'number'; name: string; min?: number; max?: number; step: number; expert?: boolean }
  | { kind: 'slider'; name: string; min: number; max: number; step: number; expert?: boolean }
  | { kind: 'color'; name: string }
  | { kind: 'vector'; name: string; step: number }
  | {
      kind: 'choice'
      name: string
      options: readonly string[]
      labelPrefix: string
      /** Rare: drawn in the emitter's folded section, not in its module's block. */
      expert?: boolean
    }
  /**
   * Two inputs each particle draws a value between: a row each, or one row when one user parameter
   * feeds both. No maximum: the engine has none, and the models reach 40 s and 320 m/s.
   */
  | { kind: 'range'; name: string; from: string; to: string; min: number; step: number }
  | { kind: 'curve'; name: 'curve' }
  /** A curve over a particle's life, always held: its points alone. */
  | { kind: 'lifeCurve'; name: 'scale' }
  | { kind: 'gradient'; name: 'gradient' }

export const isExpertField = (field: ModuleField): boolean =>
  'expert' in field && field.expert === true

export function moduleFields(module: ParticleModule): ModuleField[] {
  switch (module.type) {
    case 'emitterState':
      return [
        { kind: 'choice', name: 'loop', options: LOOP_BEHAVIORS, labelPrefix: 'particles.loops.' },
        ...(module.loop === 'multiple'
          ? [{ kind: 'number', name: 'loopCount', min: 1, step: 1 } satisfies ModuleField]
          : []),
        { kind: 'number', name: 'loopDuration', min: 0.01, step: 0.01 },
        { kind: 'number', name: 'loopDelay', min: 0, step: 0.01 },
        { kind: 'number', name: 'warmup', min: 0, step: 0.1 },
        // An emitter's scalability: set once for the platforms aimed at, rarely touched after.
        ...EFFECTS_LEVELS.map((level): ModuleField => ({
          kind: 'slider',
          name: shareField(level),
          min: 0,
          max: 1,
          step: 0.05,
          expert: true,
        })),
      ]
    case 'spawnRate':
      return [
        { kind: 'number', name: 'rate', min: 0, step: 0.1 },
        { kind: 'curve', name: 'curve' },
      ]
    case 'spawnBurst':
      return [
        { kind: 'number', name: 'count', min: 0, step: 1 },
        { kind: 'number', name: 'time', min: 0, step: 0.01 },
      ]
    case 'initializeParticle':
      return [
        {
          kind: 'range',
          name: 'lifetime',
          from: 'lifetimeMin',
          to: 'lifetimeMax',
          min: 0.01,
          step: 0.01,
        },
        { kind: 'number', name: 'size', min: 0.001, step: 0.001 },
        { kind: 'color', name: 'color' },
        { kind: 'slider', name: 'opacity', min: 0, max: 1, step: 0.01 },
        { kind: 'number', name: 'intensity', min: 0, step: 0.1 },
      ]
    case 'shapeLocation':
      return [
        {
          kind: 'choice',
          name: 'shape',
          options: LOCATION_SHAPES,
          labelPrefix: 'particles.shapes.',
        },
        module.shape === 'box'
          ? { kind: 'vector', name: 'boxSize', step: 0.01 }
          : { kind: 'number', name: 'sphereRadius', min: 0.001, step: 0.01 },
        { kind: 'vector', name: 'offset', step: 0.01 },
      ]
    case 'addVelocityInCone':
      return [
        { kind: 'range', name: 'speed', from: 'speedMin', to: 'speedMax', min: 0, step: 0.01 },
        { kind: 'slider', name: 'angle', min: 0, max: 180, step: 1 },
        { kind: 'vector', name: 'direction', step: 0.01 },
      ]
    case 'gravityForce':
      return [{ kind: 'vector', name: 'gravity', step: 0.01 }]
    case 'accelerationForce':
      return [{ kind: 'vector', name: 'acceleration', step: 0.01 }]
    case 'drag':
      return [{ kind: 'number', name: 'drag', min: 0, step: 0.01 }]
    case 'windForce':
      return [
        { kind: 'vector', name: 'velocity', step: 0.01 },
        { kind: 'number', name: 'resistance', min: 0, step: 0.01 },
      ]
    case 'curlNoiseForce':
      return [
        { kind: 'number', name: 'strength', step: 0.01 },
        { kind: 'number', name: 'frequency', min: 0.001, step: 0.01 },
        { kind: 'vector', name: 'pan', step: 0.01 },
      ]
    case 'pointAttractionForce':
      return [
        { kind: 'vector', name: 'position', step: 0.01 },
        { kind: 'number', name: 'strength', step: 0.01 },
        { kind: 'number', name: 'radius', min: 0, step: 0.01 },
        { kind: 'number', name: 'killRadius', min: 0, step: 0.01 },
      ]
    case 'vortexVelocity':
      return [
        { kind: 'vector', name: 'axis', step: 0.01 },
        { kind: 'number', name: 'turnSpeed', step: 1 },
        { kind: 'number', name: 'pull', step: 0.01 },
      ]
    case 'killParticlesInVolume':
      return [
        {
          kind: 'choice',
          name: 'volumeShape',
          options: LOCATION_SHAPES,
          labelPrefix: 'particles.shapes.',
        },
        { kind: 'vector', name: 'volumeCenter', step: 0.01 },
        module.volumeShape === 'box'
          ? { kind: 'vector', name: 'volumeSize', step: 0.01 }
          : { kind: 'number', name: 'volumeRadius', min: 0.001, step: 0.01 },
        {
          kind: 'choice',
          name: 'region',
          options: KILL_REGIONS,
          labelPrefix: 'particles.regions.',
        },
      ]
    case 'collision':
      return [
        {
          kind: 'choice',
          name: 'response',
          options: PARTICLE_RESPONSES,
          labelPrefix: 'particles.responses.',
        },
        { kind: 'slider', name: 'restitution', min: 0, max: 1, step: 0.01 },
        { kind: 'slider', name: 'friction', min: 0, max: 1, step: 0.01 },
        { kind: 'number', name: 'radiusScale', min: 0, step: 0.01 },
      ]
    case 'scaleSpriteSize':
      return [{ kind: 'lifeCurve', name: 'scale' }]
    case 'colorOverLife':
      return [
        { kind: 'gradient', name: 'gradient' },
        { kind: 'color', name: 'endColor' },
        { kind: 'slider', name: 'endOpacity', min: 0, max: 1, step: 0.01 },
      ]
    case 'spriteRenderer':
      return [
        {
          kind: 'choice',
          name: 'blend',
          options: PARTICLE_BLENDS,
          labelPrefix: 'particles.blends.',
        },
        { kind: 'number', name: 'softness', min: 0.001, step: 0.001 },
        {
          kind: 'choice',
          name: 'drawAs',
          options: PARTICLE_DRAW_AS,
          labelPrefix: 'particles.drawAs.',
        },
        ...drawnAs(module),
        {
          kind: 'choice',
          name: 'sort',
          options: PARTICLE_SORTS,
          labelPrefix: 'particles.sorts.',
        },
        { kind: 'number', name: 'sortPriority', step: 1, expert: true },
        {
          kind: 'choice',
          name: 'pass',
          options: PARTICLE_PASSES,
          labelPrefix: 'particles.passes.',
          expert: true,
        },
      ]
  }
}

/** What only one way of drawing reads: a sprite's turn, a mesh's shape and turn; a ribbon none. */
function drawnAs(module: ModuleOf<'spriteRenderer'>): ModuleField[] {
  if (module.drawAs === 'mesh')
    return [
      {
        kind: 'choice',
        name: 'meshShape',
        options: PARTICLE_MESH_SHAPES,
        labelPrefix: 'particles.meshShapes.',
      },
      {
        kind: 'choice',
        name: 'meshFacing',
        options: PARTICLE_MESH_FACINGS,
        labelPrefix: 'particles.meshFacings.',
      },
    ]
  if (module.drawAs === 'ribbon') return []
  return [
    {
      kind: 'choice',
      name: 'alignment',
      options: SPRITE_ALIGNMENTS,
      labelPrefix: 'particles.alignments.',
    },
    ...(module.alignment === 'velocity'
      ? [{ kind: 'number', name: 'stretch', min: 0, step: 0.01 } satisfies ModuleField]
      : []),
  ]
}

const BLACK = '#000000'

/** What only the particle editor's own sentence can say (`particles.needs.<id>`). */
type OwnNeed = 'blackAdditive' | 'blackBirth' | 'steadyLoop' | 'unlinked' | 'unlinkedHere'
export const PARTICLE_NEEDS: readonly OwnNeed[] = [
  'blackAdditive',
  'blackBirth',
  'steadyLoop',
  'unlinked',
  'unlinkedHere',
]

/** What a greyed row waits on: a need the Details panel words, or one of the editor's own. */
export type ParticleNeed = Need

const own = (need: OwnNeed): Need => ({ own: `particles.needs.${need}` })

const fieldName = (name: string) => ({ key: `particles.fields.${name}` })
const raise = (name: string, past = 0): Need => ({
  turn: 'raise',
  names: [fieldName(name)],
  past,
})
const lower = (name: string, past: number): Need => ({
  turn: 'lower',
  names: [fieldName(name)],
  past,
})
const fedBy = (module: ParticleModule | undefined, input: string) =>
  module?.links?.[input] !== undefined

const lit = (birth: ModuleOf<'initializeParticle'>) =>
  birth.intensity > 0 || fedBy(birth, 'intensity')
const tinted = (birth: ModuleOf<'initializeParticle'>) =>
  birth.color !== BLACK || fedBy(birth, 'color')

const birthOf = (emitter: Pick<ParticleEmitter, 'modules'>) =>
  emitter.modules.find(
    (one): one is ModuleOf<'initializeParticle'> => one.type === 'initializeParticle',
  )

/**
 * The inputs whose only effect is what the particles look like and where they go. The lifetime and
 * the capacity also move the preview's numbers (`effectInstance.ts`, `snapshot`), and the loop, the
 * rate and the bursts its timeline, so they stay free when nothing of the emitter shows.
 */
const DRAWN_ONLY: ReadonlySet<string> = new Set([
  'size',
  'color',
  'intensity',
  'shape',
  'boxSize',
  'sphereRadius',
  'offset',
  'speedMin',
  'speedMax',
  'angle',
  'direction',
  'gravity',
  'acceleration',
  'endColor',
  'endOpacity',
  'blend',
  'softness',
  'pass',
  'determinism',
  'seed',
  // What moves and shapes the particles, never how many live: the kill volume and a collision
  // that kills stay free, since they change the count the preview reads.
  'alignment',
  'stretch',
  'scale',
  'drag',
  'velocity',
  'resistance',
  'strength',
  'frequency',
  'pan',
  'position',
  'axis',
  'turnSpeed',
  'pull',
  'restitution',
  'friction',
  'radiusScale',
])

/**
 * Why nothing of the emitter shows, whatever comes in: an opacity of 0 at birth covers nothing for
 * life (`plan.ts`, `ratio`; the draw's `coverage`), and light of no colour adds nothing (`BLENDS`).
 * What cures it stays free: the opacity, the intensity, the colour, the blend.
 */
function unseen(
  emitter: Pick<ParticleEmitter, 'modules'>,
  input: string,
): ParticleNeed | undefined {
  const birth = birthOf(emitter)
  if (!birth || !DRAWN_ONLY.has(input)) return undefined
  if (birth.opacity <= 0 && !fedBy(birth, 'opacity')) return raise('opacity')
  const adds = emitter.modules.some(
    one => one.type === 'spriteRenderer' && one.blend === 'additive',
  )
  if (!adds || input === 'blend' || input === 'intensity') return undefined
  if (!lit(birth)) return raise('intensity')
  return tinted(birth) || input === 'color' ? undefined : own('blackAdditive')
}

/**
 * What an input of `module` waits on before its value can change the image, as `emitter` stands:
 * greyed until then, and its tooltip says what to do first. The first unmet need is the one said.
 * An input a user parameter feeds frees what waits on it, since nothing here knows what the game
 * will give it, and no row ever waits on a row that waits on it.
 */
export function fieldWaitsOn(
  module: ParticleModule,
  emitter: Pick<ParticleEmitter, 'modules'>,
  input: string,
): ParticleNeed | undefined {
  const dark = unseen(emitter, input)
  if (dark) return dark
  const enabled = emitter.modules.filter(one => one.enabled)
  const birth = birthOf(emitter)
  switch (module.type) {
    case 'emitterState': {
      if (input !== 'loopDuration' || module.loop !== 'infinite' || module.loopDelay > 0) return
      // A loop forever with nothing in it that marks time plays the same at any length
      // (`effectInstance.ts`, `advance` and `spawnNow`).
      const marked = enabled.some(
        one =>
          (one.type === 'spawnBurst' && (one.count > 0 || fedBy(one, 'count'))) ||
          (one.type === 'spawnRate' &&
            one.curve !== undefined &&
            (one.rate > 0 || fedBy(one, 'rate'))),
      )
      return marked ? undefined : own('steadyLoop')
    }
    case 'spawnRate':
      // The curve only multiplies the rate (`effectInstance.ts`, `spawnNow`).
      return input === 'curve' && module.rate <= 0 && !fedBy(module, 'rate')
        ? raise('rate')
        : undefined
    case 'spawnBurst': {
      const state = enabled.find(one => one.type === 'emitterState')
      const duration = state?.type === 'emitterState' ? state.loopDuration : 2
      // At or past the loop's end a burst never fires (`effectInstance.ts`, `advance`): the time
      // is the way out, so it never waits itself.
      const inLoop = module.time < duration
      if (input === 'count') return inLoop ? undefined : lower('time', duration)
      // A burst of nothing fires nothing (`effectInstance.ts`, `fire`).
      if (input === 'time' && inLoop && module.count <= 0 && !fedBy(module, 'count'))
        return raise('count')
      return undefined
    }
    case 'initializeParticle':
      // Times an intensity of 0, any colour is black (`plan.ts`, `color`). Not the other way round:
      // an intensity waiting on the colour would lock both at once.
      return input === 'color' && !lit(module) ? raise('intensity') : undefined
    case 'addVelocityInCone': {
      if (input !== 'angle' && input !== 'direction') return
      // A speed of 0 leaves the cone nothing to aim (the engine's `ParticleEmitter.birth`).
      const moves =
        module.speedMin !== 0 ||
        module.speedMax !== 0 ||
        fedBy(module, 'speedMin') ||
        fedBy(module, 'speedMax')
      if (!moves)
        return {
          turn: 'raise',
          names: [fieldName('speedMax'), fieldName('speedMin')],
          past: 0,
        }
      // At 180° the draw is uniform over the whole sphere: turning its axis changes nothing.
      return input === 'direction' && module.angle >= 180 && !fedBy(module, 'angle')
        ? lower('angle', 180)
        : undefined
    }
    case 'colorOverLife':
      // The end is played as a factor of the birth (`plan.ts`, `ratio`): nothing multiplies a 0.
      if (input !== 'endColor' || !birth) return undefined
      if (!lit(birth)) return raise('intensity')
      return tinted(birth) ? undefined : own('blackBirth')
    case 'spriteRenderer':
      if (input !== 'sort') return undefined
      // A ribbon runs in its particles' birth order (the engine's depth sort), and light added up
      // shows the same in any order.
      if (module.drawAs === 'ribbon') return { turn: 'change', names: [fieldName('drawAs')] }
      return module.blend === 'additive'
        ? { turn: 'change', names: [fieldName('blend')] }
        : undefined
    default:
      return undefined
  }
}

/** What the draws' switch waits on: an emitter that shows. */
export const determinismWaitsOn = (
  emitter: Pick<ParticleEmitter, 'modules'>,
): ParticleNeed | undefined => unseen(emitter, 'determinism')

/** What the seed waits on: it draws the particles of a deterministic emitter, a fresh one else. */
export const seedWaitsOn = (
  emitter: Pick<ParticleEmitter, 'determinism' | 'modules'>,
): ParticleNeed | undefined => {
  const dark = unseen(emitter, 'seed')
  if (dark) return dark
  return emitter.determinism ? undefined : needOn('particles.emitter.determinism')
}

/** What the actor's auto start waits on: a system to start (`effects.ts`, `load`). */
export const autoStartWaitsOn = (system: string): ParticleNeed | undefined =>
  system === '' ? needChange('particles.actor.system') : undefined

/** Whether an input that plays reads this user parameter: nothing else shows its value on screen. */
export const isParameterRead = (system: ParticleSystem, name: string): boolean =>
  system.emitters.some(
    emitter =>
      emitter.enabled &&
      emitter.modules.some(
        module => module.enabled && Object.values(module.links ?? {}).includes(name),
      ),
  )

/**
 * Whether a parameter's value row is drawn. A vector's row of the stack has no link button
 * (`PropertyControl`, `vectorControl`): one nothing is linked to has no way out from this panel, so
 * it is left out rather than greyed. Linked to a module turned off, the way out is that module.
 */
export const isParameterValueShown = (system: ParticleSystem, parameter: ParticleParameter) =>
  parameter.type !== 'vector' ||
  system.emitters.some(emitter =>
    emitter.modules.some(module => Object.values(module.links ?? {}).includes(parameter.name)),
  )

export type FadeStop = { color: string; opacity: number }

/**
 * The colour a particle really dies with: the engine multiplies the one it is born with
 * (`plan.ts`, `ratio`), so a channel or an opacity at 0 at birth stays at 0, whatever is asked.
 */
export function playedEnd(birth: FadeStop, end: FadeStop): FadeStop {
  const channel = (at: number) => {
    const held = birth.color.slice(at, at + 2)
    return held === '00' ? held : end.color.slice(at, at + 2)
  }
  return {
    color: `#${channel(1)}${channel(3)}${channel(5)}`,
    opacity: birth.opacity > 0 ? end.opacity : 0,
  }
}

/** A field's value on a fresh module: what its reset puts back. */
export function fallbackOf(module: ParticleModule, name: string): unknown {
  const fresh: Record<string, unknown> = { ...newModule(module.type) }
  return fresh[name]
}

/** The user parameter type an input reads, or null when it takes no link. */
export const linkTypeOf = (module: ParticleModule, input: string): ParticleParameterType | null =>
  LINKABLE[module.type][input] ?? null

/** A field of the module by name, as the form reads it. */
export function fieldValue(module: ParticleModule, name: string): unknown {
  const fields: Record<string, unknown> = { ...module }
  return fields[name]
}

/**
 * Every field name the stack can show, both ends of a range and the curve's points included —
 * what the translation guard reads, since the labels are composed from these names.
 */
export const MODULE_FIELD_NAMES: readonly string[] = [
  ...new Set(
    MODULE_TYPES.flatMap(type => {
      const fresh = newModule(type)
      const variants: ParticleModule[] =
        fresh.type === 'emitterState'
          ? [fresh, { ...fresh, loop: 'multiple' }]
          : fresh.type === 'shapeLocation'
            ? [fresh, { ...fresh, shape: 'sphere' }]
            : fresh.type === 'killParticlesInVolume'
              ? [fresh, { ...fresh, volumeShape: 'sphere' }]
              : fresh.type === 'spriteRenderer'
                ? [fresh, { ...fresh, alignment: 'velocity' }, { ...fresh, drawAs: 'mesh' }]
                : [fresh]
      return variants
        .flatMap(module => moduleFields(module))
        .flatMap(field =>
          field.kind === 'range' ? [field.name, field.from, field.to] : [field.name],
        )
    }),
  ),
  'curvePoints',
]
