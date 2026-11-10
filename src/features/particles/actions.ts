import { z } from 'zod'
import { UNNAMED } from '@/features/library/templateWords'
import { defineAction, type ActionDef } from '@/core/actions/registry'
import { fileFamily } from '@/features/document/fileDocumentFamily'
import { newId } from '@/model/factory'
import {
  addEmitter,
  addModule,
  duplicateEmitter,
  emitterOf,
  linkInput,
  patchEmitter,
  patchModule,
  removeEmitter,
  removeModule,
  removeParameter,
  setParameter,
} from '@/model/particleEdits'
import {
  EFFECTS_FOLDER,
  LINKABLE,
  MODULE_TYPES,
  newEmitter,
  newModule,
  PARTICLE_SYSTEM_EXTENSION,
  ParticleParameter,
  ParticleSystem,
} from '@/model/particleSystem'
import { PARTICLE_TEMPLATES, ParticleTemplate } from '@/model/particleTemplates'
import { noProject } from '@/stores/project'
import { createParticleSystemFile } from './createParticleSystem'
import { particleDocuments } from './particleDocuments'
import { particlePreviews } from './previewRegistry'

/**
 * The particle system editor as agents drive it: emitters added,
 * modules of their stacks added, set and removed, user parameters and their links, each an
 * undoable step of that file, saved by `particleSystem.save`; and the preview of its tab.
 */

const linkable = MODULE_TYPES.filter(type => Object.keys(LINKABLE[type]).length > 0)
  .map(type => `${type}: ${Object.keys(LINKABLE[type]).join(', ')}`)
  .join('; ')

const FORMAT_HINT = `A particle system is a ${PARTICLE_SYSTEM_EXTENSION} (JSON) a particleEffect actor plays (patch { system: <path> }): { format: "trillion3d.particles", version: 1, parameters: [{ name, type: "float" | "vector" | "color", value }] (values gameplay sets, which module inputs read once linked), emitters: [{ id, name, enabled, determinism, seed (draws the particles when determinism is on), capacity? (absent = automatic), modules: [...] }] }. Each emitter is one engine pool, drawn as its spriteRenderer says. Its modules (its stack, kept in this order; each { type, enabled, links? }): emitterState { loop: "infinite" | "multiple" | "once", loopCount (read by "multiple" only), loopDuration (s), loopDelay (s, before each loop, the first included), warmup (s played at once when it starts: smoke or clouds formed from the first frame), smoothShare, balancedShare, fineShare, maxShare, cinematicShare (0-1: the share of its rate and bursts spawned at that effects quality level, world.quality's effects group; a burst keeps one particle at least; 1 by default) } (required); spawnRate { rate (/s, fractions allowed), curve?: [{ t 0-1 of the loop, value multiplier }] }; spawnBurst { time (s into the loop; at or past loopDuration it never fires), count } (several allowed); initializeParticle { lifetimeMin, lifetimeMax (s), size (radius m, multiplied by the actor's scale, constant over a life), color "#rrggbb", opacity 0-1, intensity (×colour for the whole life, past 1 glows) } (required); shapeLocation { shape: "box" | "sphere", boxSize [x,y,z] (box only, 0 or more: a 0 axis flattens it), sphereRadius (sphere only), offset [x,y,z] (the shape's centre from the actor, its frame) } (each particle born anywhere in it, following the actor); addVelocityInCone { direction [x,y,z] (actor frame; ignored at angle 180), angle 0-180°, speedMin, speedMax (m/s; without this module particles are born still) }; gravityForce { gravity [x,y,z] m/s² } and accelerationForce { acceleration } (summed, world frame); drag { drag (share of its speed lost a second) }; windForce { velocity [x,y,z] m/s world, resistance (share of the gap to the wind closed a second) }; curlNoiseForce { strength m/s², frequency (eddies a metre), pan [x,y,z] m/s }; pointAttractionForce { position [x,y,z] (actor frame), strength m/s² (below 0 pushes), radius (0: any distance), killRadius }; vortexVelocity { axis [x,y,z] (actor frame), turnSpeed °/s, pull m/s² toward the axis }; killParticlesInVolume { volumeShape: "box" | "sphere", volumeCenter [x,y,z] (actor frame), volumeSize (box), volumeRadius (sphere), region: "inside" | "outside" (where they die) }; collision { response: "bounce" | "stop" | "kill", restitution 0-1, friction 0-1, radiusScale } (against the surfaces the image shows); scaleSpriteSize { scale: [{ t 0-1 of the life, value multiplier }] } (size over life); colorOverLife { endColor, endOpacity } (linear from birth to death, played as a factor of the birth values: a colour channel or an opacity at 0 at birth stays 0, an endOpacity above the birth opacity fades in); spriteRenderer { blend: "additive" (light adds up: fire, sparks) | "premultiplied" (covers what is behind: smoke, dust), softness (m over which a particle fades before the surface behind it), pass: "afterDepthOfField" (the default: no focus blur) | "beforeDepthOfField" (blurred with the scene) | "afterMotionBlur" (neither temporal anti-aliasing nor motion blur smears it), drawAs: "sprite" (a soft disc each) | "ribbon" (one band through the live particles, oldest to newest: trails, streamers, bolts) | "mesh" (a small mesh each: debris, shards, leaves), alignment: "camera" | "velocity" (sprite only: stretched along its motion: rain, sparks), stretch (s of travel its length takes, velocity only), meshShape: "cube" | "shard" | "gem" | "leaf" (mesh only, its size its radius), meshFacing: "tumble" (turns about an axis drawn at birth) | "velocity" (points along its motion) (mesh only), sort: "none" | "viewDepth" | "viewDistance" (the farthest first, for premultiplied smoke; a ribbon keeps its birth order), sortPriority (pools of a lower one are drawn behind a higher one wherever each stands: smoke 0 under fire 1) } (required). Each module but spawnBurst, gravityForce and accelerationForce at most once per emitter. links maps an input to a user parameter of its type: ${linkable}. No module offers textures (flipbooks) yet.`

const PATH = z
  .string()
  .optional()
  .describe(
    `The particle system, a ${PARTICLE_SYSTEM_EXTENSION} project path such as "Effects/Fire.particles.json". Default: the system whose tab is in front.`,
  )
const EMITTER = z.string().min(1).describe('The emitter id (particleSystem.get lists them)')
const INDEX = z
  .number()
  .int()
  .min(0)
  .describe("The module's 0-based index in the emitter's modules, as particleSystem.get lists them")

const family = fileFamily({
  kind: 'particleSystem',
  documents: particleDocuments,
  schema: ParticleSystem,
  extension: PARTICLE_SYSTEM_EXTENSION,
  noun: 'particle system',
})

const answer = (path: string) => ({ ...family.held(path), system: family.value(path) })

/** One checked, undoable step of the file, answered with the system as held. */
async function step(path: string | undefined, change: (system: ParticleSystem) => ParticleSystem) {
  const at = await family.edit(path, system => family.checked(change(system)))
  return answer(at)
}

const READ_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'particleSystem.list',
    title: 'actions.particleSystem.list',
    description: `Lists the particle systems (${PARTICLE_SYSTEM_EXTENSION}) of the project: path, emitter ids and names, user parameter names, whether a tab holds unsaved changes. Also the templates particleSystem.create takes.`,
    input: z.object({}),
    risk: 'read',
    unavailable: noProject,
    run: async () => ({
      systems: await family.list(system => ({
        emitters: system.emitters.map(({ id, name }) => ({ id, name })),
        parameters: system.parameters.map(parameter => parameter.name),
      })),
      templates: PARTICLE_TEMPLATES,
    }),
  }),
  defineAction({
    name: 'particleSystem.get',
    title: 'actions.particleSystem.get',
    description: `Reads a particle system as the editor holds it (unsaved edits included): the system, whether it is dirty, and the problem a save would report. ${FORMAT_HINT}`,
    input: z.object({ path: PATH }),
    risk: 'read',
    unavailable: noProject,
    run: async ({ path }) => answer(await family.target(path, false)),
  }),
]

const EDIT_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'particleSystem.create',
    title: 'actions.particleSystem.create',
    description: `Creates a particle system from a template in <name>${PARTICLE_SYSTEM_EXTENSION} of the effects role’s folder (${EFFECTS_FOLDER} by default, found by its role marker, laid down if missing) or of folder, opens it in the particle system editor and returns its path and system. Templates: fire (flames and embers, user parameter Rate), smoke, sparks (a burst every 1.2 s), rain (over 8 × 8 m: place the actor about 5 m up), dust (motes in a 4 × 2 × 4 m box), magic (a pulsing glow, user parameter Color), empty (one plain emitter). Place it with level.addActor { kind: "particleEffect", patch: { system: <path> } }. ${FORMAT_HINT}`,
    input: z.object({
      template: ParticleTemplate.default('fire'),
      name: z
        .string()
        .min(1)
        .optional()
        .describe(`File name without extension, e.g. "Campfire". ${UNNAMED}`),
      folder: z.string().optional().describe(`Project folder; default "${EFFECTS_FOLDER}"`),
      open: z.boolean().default(true),
    }),
    risk: 'files',
    unavailable: noProject,
    run: async ({ template, name, folder, open }) => {
      const { path, system } = await createParticleSystemFile({ template, name, folder })
      if (open) family.open(path)
      return { path, system }
    },
  }),
  defineAction({
    name: 'particleSystem.set',
    title: 'actions.particleSystem.set',
    description: `Replaces a particle system whole with the one given, validated against the format (one undoable step; save with particleSystem.save). A file that did not parse is written at once instead. ${FORMAT_HINT}`,
    input: z.object({ path: z.string().min(1), system: ParticleSystem }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, system }) => ({ ...(await family.replace(path, system)), system }),
  }),
  defineAction({
    name: 'particleSystem.addEmitter',
    title: 'actions.particleSystem.addEmitter',
    description:
      'Adds an emitter to a particle system: a copy of the emitter `copyOf`, or a plain one (emitter state, spawn rate, initialize particle, cone velocity, colour over life, sprite renderer). Returns the system; the new emitter is last, or right after the one copied. One undoable step; save with particleSystem.save.',
    input: z.object({
      path: PATH,
      name: z.string().min(1).optional(),
      copyOf: z.string().optional().describe('The id of an emitter to duplicate'),
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, name, copyOf }) =>
      step(path, system => {
        const id = newId('e')
        if (copyOf) {
          const source = emitterOf(system, copyOf)
          return duplicateEmitter(system, copyOf, id, name ?? `${source.name} 2`)
        }
        return addEmitter(system, newEmitter(id, name ?? `Emitter ${system.emitters.length + 1}`))
      }),
  }),
  defineAction({
    name: 'particleSystem.setEmitter',
    title: 'actions.particleSystem.setEmitter',
    description:
      "Changes an emitter's own properties: name (what a script's burst aims at), enabled, determinism (true: the same seed each time; false: a fresh one for every play), seed (read with determinism on only), capacity (particles its pool holds, the oldest replaced past it; null for automatic). One undoable step.",
    input: z.object({
      path: PATH,
      emitter: EMITTER,
      patch: z.object({
        name: z.string().optional(),
        enabled: z.boolean().optional(),
        determinism: z.boolean().optional(),
        seed: z.number().int().min(0).optional(),
        capacity: z.number().int().min(1).max(1_000_000).nullable().optional(),
      }),
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, emitter, patch }) =>
      step(path, system => patchEmitter(system, emitter, patch)),
  }),
  defineAction({
    name: 'particleSystem.removeEmitter',
    title: 'actions.particleSystem.removeEmitter',
    description: 'Removes an emitter from a particle system. One undoable step.',
    input: z.object({ path: PATH, emitter: EMITTER }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, emitter }) => step(path, system => removeEmitter(system, emitter)),
  }),
  defineAction({
    name: 'particleSystem.addModule',
    title: 'actions.particleSystem.addModule',
    description: `Adds a module to an emitter's stack, at its stage, with the module's defaults overridden by values. Refused when the emitter already holds one of a type it may hold once (every type but spawnBurst, gravityForce, accelerationForce). Returns the system; read the module's index from it. One undoable step. ${FORMAT_HINT}`,
    input: z.object({
      path: PATH,
      emitter: EMITTER,
      type: z.enum(MODULE_TYPES),
      values: z.record(z.string(), z.unknown()).optional().describe('Fields over the defaults'),
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, emitter, type, values }) =>
      step(path, system => {
        const added = addModule(system, emitter, newModule(type))
        if (!values) return added
        const held = emitterOf(added, emitter).modules
        const index = held.findLastIndex(module => module.type === type)
        return patchModule(added, emitter, index, values)
      }),
  }),
  defineAction({
    name: 'particleSystem.setModule',
    title: 'actions.particleSystem.setModule',
    description: `Sets fields of the module at index of an emitter (enabled included; a required module stays on). A field set to null is cleared (spawnRate.curve). One undoable step. ${FORMAT_HINT}`,
    input: z.object({
      path: PATH,
      emitter: EMITTER,
      index: INDEX,
      patch: z.record(z.string(), z.unknown()),
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, emitter, index, patch }) =>
      step(path, system => patchModule(system, emitter, index, patch)),
  }),
  defineAction({
    name: 'particleSystem.removeModule',
    title: 'actions.particleSystem.removeModule',
    description:
      'Removes the module at index of an emitter. Refused for emitterState, initializeParticle and spriteRenderer, which every emitter keeps. One undoable step.',
    input: z.object({ path: PATH, emitter: EMITTER, index: INDEX }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, emitter, index }) =>
      step(path, system => removeModule(system, emitter, index)),
  }),
  defineAction({
    name: 'particleSystem.setParameter',
    title: 'actions.particleSystem.setParameter',
    description:
      'Adds a user parameter (a value of the system that module inputs read once linked) or replaces the one named `rename ?? parameter.name`: a float, a vector [x, y, z] or a colour #rrggbb with its default value. Renamed, every link follows; its type changed, the links that read the old type go. Gameplay sets it by actor (parameters) and by script (effect.setParameter). One undoable step.',
    input: z.object({
      path: PATH,
      parameter: ParticleParameter,
      rename: z.string().optional().describe('The name of the parameter to replace'),
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, parameter, rename }) =>
      step(path, system => setParameter(system, parameter, rename)),
  }),
  defineAction({
    name: 'particleSystem.removeParameter',
    title: 'actions.particleSystem.removeParameter',
    description:
      'Removes a user parameter; the inputs linked to it read their own value again. One undoable step.',
    input: z.object({ path: PATH, name: z.string().min(1) }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, name }) => step(path, system => removeParameter(system, name)),
  }),
  defineAction({
    name: 'particleSystem.linkInput',
    title: 'actions.particleSystem.linkInput',
    description: `Links an input of the module at index (or several: both ends of a range, lifetimeMin and lifetimeMax) to a user parameter of its type (parameter null unlinks): the input then plays the parameter's value, set per actor or by script. Linkable inputs: ${linkable}. One undoable step.`,
    input: z.object({
      path: PATH,
      emitter: EMITTER,
      index: INDEX,
      input: z.union([z.string().min(1), z.array(z.string().min(1)).min(1)]),
      parameter: z.string().nullable(),
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, emitter, index, input, parameter }) =>
      step(path, system =>
        (typeof input === 'string' ? [input] : input).reduce(
          (held, one) => linkInput(held, emitter, index, one, parameter),
          system,
        ),
      ),
  }),
  ...family.historyActions({
    path: PATH,
    save: `Writes a particle system to its ${PARTICLE_SYSTEM_EXTENSION}. Refused, with the reason, when the system (or the JSON typed in its tab) does not pass the format.`,
    undo: 'Undoes the last edit of a particle system (its own history, apart from the scene).',
    redo: 'Redoes the last undone edit of a particle system.',
  }),
]

/** What the preview of a system's tab does: start over from nothing, start, stop, and a burst. */
const PREVIEW_COMMANDS = ['restart', 'activate', 'deactivate', 'burst'] satisfies string[]

const PREVIEW_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'particleSystem.preview',
    title: 'actions.particleSystem.preview',
    description:
      "Drives the live preview of a particle system's tab (it changes no file): restart (every particle gone, every loop from its start), activate (spawning again), deactivate (spawning stops, the particles alive finish), burst (count particles now in every emitter, or in emitter). Returns each emitter's loop time, loop count, pools and particles alive (the GPU's count, a few frames late). The tab must be open.",
    input: z.object({
      path: PATH,
      command: z.enum(PREVIEW_COMMANDS).optional().describe('Absent: only reads the state'),
      count: z.number().int().min(1).max(100_000).default(50),
      emitter: z.string().optional(),
    }),
    risk: 'read',
    unavailable: noProject,
    run: async ({ path, command, count, emitter }) => {
      const at = await family.target(path)
      const preview = particlePreviews.get(at)
      if (!preview) throw new Error(`The preview of ${at} is not shown: bring its tab forward`)
      if (command === 'restart') preview.restart()
      else if (command === 'activate') preview.activate()
      else if (command === 'deactivate') preview.deactivate()
      else if (command === 'burst') preview.burst(count, emitter)
      return { path: at, active: preview.active(), emitters: preview.snapshot() }
    },
  }),
]

export const PARTICLE_ACTIONS: ActionDef[] = [...READ_ACTIONS, ...EDIT_ACTIONS, ...PREVIEW_ACTIONS]
