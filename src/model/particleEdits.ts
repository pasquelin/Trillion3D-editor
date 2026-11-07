import {
  LINKABLE,
  MODULE_FACTS,
  ParticleModule,
  sortedModules,
  type ParticleEmitter,
  type ParticleParameter,
  type ParticleSystem,
} from './particleSystem'

/**
 * The edits of a particle system, pure: each returns a new system or refuses with a sentence an
 * agent can act on. The actions (`features/particles/actions.ts`) make each one undoable step.
 */

export function emitterOf(system: ParticleSystem, id: string): ParticleEmitter {
  const emitter = system.emitters.find(one => one.id === id)
  if (!emitter)
    throw new Error(
      `No emitter "${id}": the system has ${system.emitters.map(one => one.id).join(', ') || 'none'}`,
    )
  return emitter
}

function withEmitter(
  system: ParticleSystem,
  id: string,
  change: (emitter: ParticleEmitter) => ParticleEmitter,
): ParticleSystem {
  const held = emitterOf(system, id)
  return { ...system, emitters: system.emitters.map(one => (one === held ? change(one) : one)) }
}

export function addEmitter(system: ParticleSystem, emitter: ParticleEmitter): ParticleSystem {
  if (system.emitters.some(one => one.id === emitter.id))
    throw new Error(`An emitter "${emitter.id}" exists already`)
  return {
    ...system,
    emitters: [...system.emitters, { ...emitter, modules: sortedModules(emitter.modules) }],
  }
}

export function removeEmitter(system: ParticleSystem, id: string): ParticleSystem {
  emitterOf(system, id)
  return { ...system, emitters: system.emitters.filter(one => one.id !== id) }
}

type EmitterPatch = Partial<Pick<ParticleEmitter, 'name' | 'enabled' | 'determinism' | 'seed'>> & {
  /** null gives the capacity back to its automatic value. */
  capacity?: number | null
}

export function patchEmitter(
  system: ParticleSystem,
  id: string,
  patch: EmitterPatch,
): ParticleSystem {
  return withEmitter(system, id, emitter => {
    const { capacity, ...rest } = patch
    const next: ParticleEmitter = { ...emitter, ...rest }
    if (capacity === null) delete next.capacity
    else if (capacity !== undefined) next.capacity = capacity
    return next
  })
}

/** A copy of the emitter beside it, under a new id. */
export function duplicateEmitter(
  system: ParticleSystem,
  id: string,
  copyId: string,
  name: string,
): ParticleSystem {
  const held = emitterOf(system, id)
  const at = system.emitters.indexOf(held) + 1
  const copy: ParticleEmitter = { ...structuredClone(held), id: copyId, name }
  return {
    ...system,
    emitters: [...system.emitters.slice(0, at), copy, ...system.emitters.slice(at)],
  }
}

function moduleAt(emitter: ParticleEmitter, index: number): ParticleModule {
  const module = emitter.modules[index]
  if (!module)
    throw new Error(`${emitter.name} has no module at ${index}: it has ${emitter.modules.length}`)
  return module
}

/** A module added where its stage puts it; refused when the emitter holds one and may hold no more. */
export function addModule(
  system: ParticleSystem,
  emitterId: string,
  module: ParticleModule,
): ParticleSystem {
  return withEmitter(system, emitterId, emitter => {
    if (MODULE_FACTS[module.type].unique && emitter.modules.some(one => one.type === module.type))
      throw new Error(`${emitter.name} already has a ${module.type} module, and holds one at most`)
    return { ...emitter, modules: sortedModules([...emitter.modules, module]) }
  })
}

/**
 * Fields of the module at `index` replaced, the result checked against its type: a required
 * module stays on, and a field outside its type is refused rather than dropped.
 */
export function patchModule(
  system: ParticleSystem,
  emitterId: string,
  index: number,
  patch: Record<string, unknown>,
): ParticleSystem {
  return withEmitter(system, emitterId, emitter => {
    const held = moduleAt(emitter, index)
    if ('type' in patch && patch.type !== held.type)
      throw new Error(`A module keeps its type: remove it and add a ${String(patch.type)} instead`)
    if (MODULE_FACTS[held.type].required && patch.enabled === false)
      throw new Error(`${held.type} is required: it cannot be turned off`)
    const merged: Record<string, unknown> = { ...held, ...patch }
    for (const [key, value] of Object.entries(patch)) if (value === null) delete merged[key]
    const read = ParticleModule.safeParse(merged)
    if (!read.success) throw new Error(read.error.issues.map(issue => issue.message).join('; '))
    const extra = Object.keys(patch).filter(key => !(key in read.data) && patch[key] !== null)
    if (extra.length) throw new Error(`${held.type} has no ${extra.join(', ')}`)
    return {
      ...emitter,
      modules: emitter.modules.map((one, at) => (at === index ? read.data : one)),
    }
  })
}

export function removeModule(
  system: ParticleSystem,
  emitterId: string,
  index: number,
): ParticleSystem {
  return withEmitter(system, emitterId, emitter => {
    const held = moduleAt(emitter, index)
    if (MODULE_FACTS[held.type].required)
      throw new Error(`${held.type} is required: every emitter keeps one`)
    return { ...emitter, modules: emitter.modules.filter((_, at) => at !== index) }
  })
}

/**
 * The input of the module at `index` reads the user parameter `parameter`, or its own value again
 * when `parameter` is null; refused when the input takes no link or the types differ.
 */
export function linkInput(
  system: ParticleSystem,
  emitterId: string,
  index: number,
  input: string,
  parameter: string | null,
): ParticleSystem {
  return withEmitter(system, emitterId, emitter => {
    const held = moduleAt(emitter, index)
    const wanted = LINKABLE[held.type][input]
    if (!wanted)
      throw new Error(
        `${held.type}.${input} takes no link; linkable: ${Object.keys(LINKABLE[held.type]).join(', ') || 'none'}`,
      )
    const links = { ...held.links }
    if (parameter === null) delete links[input]
    else {
      const found = system.parameters.find(one => one.name === parameter)
      if (!found) throw new Error(`No user parameter "${parameter}": add it first`)
      if (found.type !== wanted)
        throw new Error(
          `${held.type}.${input} reads a ${wanted}, and ${parameter} is a ${found.type}`,
        )
      links[input] = parameter
    }
    const next: ParticleModule = { ...held, links }
    if (Object.keys(links).length === 0) delete next.links
    return { ...emitter, modules: emitter.modules.map((one, at) => (at === index ? next : one)) }
  })
}

/** Every link to `name` rewritten by `rename` (to a new name, or to nothing). */
function relinked(system: ParticleSystem, name: string, rename: string | null): ParticleSystem {
  return {
    ...system,
    emitters: system.emitters.map(emitter => ({
      ...emitter,
      modules: emitter.modules.map(module => {
        if (!module.links || !Object.values(module.links).includes(name)) return module
        const links = Object.fromEntries(
          Object.entries(module.links).flatMap(([input, linked]) =>
            linked !== name ? [[input, linked]] : rename === null ? [] : [[input, rename]],
          ),
        )
        const next: ParticleModule = { ...module, links }
        if (Object.keys(links).length === 0) delete next.links
        return next
      }),
    })),
  }
}

/**
 * A user parameter added, or the one named `rename ?? parameter.name` replaced: renamed, every
 * link follows; its type changed, the links that read the old type go.
 */
export function setParameter(
  system: ParticleSystem,
  parameter: ParticleParameter,
  previous?: string,
): ParticleSystem {
  const name = previous ?? parameter.name
  const held = system.parameters.find(one => one.name === name)
  if (previous !== undefined && !held) throw new Error(`No user parameter "${previous}"`)
  if (parameter.name !== name && system.parameters.some(one => one.name === parameter.name))
    throw new Error(`A user parameter "${parameter.name}" exists already`)
  const parameters = held
    ? system.parameters.map(one => (one === held ? parameter : one))
    : [...system.parameters, parameter]
  let next: ParticleSystem = { ...system, parameters }
  if (held && held.type !== parameter.type) next = relinked(next, name, null)
  else if (held && parameter.name !== name) next = relinked(next, name, parameter.name)
  return next
}

export function removeParameter(system: ParticleSystem, name: string): ParticleSystem {
  if (!system.parameters.some(one => one.name === name))
    throw new Error(`No user parameter "${name}"`)
  return relinked(
    { ...system, parameters: system.parameters.filter(one => one.name !== name) },
    name,
    null,
  )
}
