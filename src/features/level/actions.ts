import { z } from 'zod'
import { folderField } from '@shared/domain/folderRole'
import { upgradedPlayer } from '@/model/levelUpgrade'
import { GameModeField, inheriting } from '@/model/gameMode'
import { defineAction, editContext, type ActionDef } from '@/core/actions/registry'
import { jointMove, SCENE_HISTORY } from '@/features/sequenceEditor/jointHistory'
import { KEPT, LeavingAnswer, settleLeaving } from '@/features/shell/Document/unsavedDocuments'
import type { HeldDocument } from '@/features/shell/documents'
import { createActor, createComponent, isCameraRig, rigCamera } from '@/model/factory'
import {
  addActors,
  duplicateActors,
  groupActors,
  patchActor,
  patchActors,
  patchedActor,
  removeActors,
  reorderActors,
  reparent,
  setTransforms,
  ungroupActors,
  updateSettings,
} from '@/model/edits'
import { actorMatches, actorProperty } from '@/model/findActors'
import { actorById, actorsById } from '@/model/hierarchy'
import { machined, machinesOf } from '@/model/machine'
import { loadEngineSchema } from '@/engine/engineSchema'
import {
  Actor,
  ActorPatch,
  ComponentType,
  LevelSettings,
  LightType,
  PlayerPatch,
  Shape,
  SKY_PARTS,
  Transform,
  Vec3,
  type ActorKind,
} from '@/model/level'
import { createLevelFile, openLevelFile, saveLevel, saveLevelAs } from '@/project/levelFiles'
import { withoutLockedAxes } from '@/model/axisLocks'
import { canHang } from '@/model/skybox'
import { REPLACED_BY_PICTURE } from '@/model/skyParts'
import {
  editLevel,
  editLevelDocument,
  holdAxis,
  noLevel,
  noLevelOpen,
  noScene,
  redoLevel,
  requireActor,
  requireLevel,
  selectActors,
  undoLevel,
  useLevelStore,
} from '@/stores/level'
import { noProject } from '@/stores/project'
import { litForWater } from '@/features/water/drawing'
import { templateStem, UNNAMED } from '@/features/library/templateWords'
import { i18n } from '@/i18n/i18n'
import { safeFileName, SKYBOX_EXTENSION, VIDEO_EXTENSIONS } from '@/model/project'
import {
  moduleOfPlayerMode,
  moduleOfSetting,
  modulesOfDuplicate,
  modulesOfEdit,
  modulesOfNew,
  modulesOfPost,
} from '@/model/kindModules'
import { askedPatch, changedProps, checkComponents, storedProps } from './componentObjects'

/** Every edit of the open level an agent or a menu can make. */

/**
 * The scene's own document: the unsaved work `level.open` and `level.create` settle once the scene
 * coming is known to come (`settleLeaving`). A sequence open stays open with its own work: it is a
 * document of its own (`sequenceEditorTrail.ts`).
 */
const isScene = (document: HeldDocument): boolean => document.kind === 'level'

const KINDS = [
  'mesh',
  'light',
  'camera',
  'group',
  'armCamera',
  'cameraRail',
  'cameraCrane',
  'bodyCapsule',
  'playerStart',
  'trigger',
  'model',
  'constraint',
  'particleEffect',
  'ambientSound',
  'audioVolume',
  'fogSphere',
  'planarReflection',
  'cubeCapture',
  'water',
  'waterExclusion',
  'sequencePlayer',
] satisfies ActorKind[]

/** A new actor as `level.addActor` takes it: what a sequence's own actors are made from too. */
export const NewActor = z.object({
  kind: z
    .enum(KINDS)
    .describe(
      'mesh = a shape; armCamera = an avatar\'s camera boom, its Camera child at its socket (patch { character: the arm\'s engine fields, by name (engine.schema objects=character, arm…; level.actorSchema) }); cameraRail = a camera rail, a curve whose mount a camera glides along, unseen in the game: it comes with its Camera on the mount, 1.6 m up and looking along the rail (patch { points: [[x, y, z], …] at least two, metres in its frame, the whole list at once; mountPosition: 0 at the first point to 1 at the last, by length; lockOrientation: the mount faces the way the rail runs }; a Level Sequence keys its mountPosition track for a tracking shot, a cut on the camera filming it); cameraCrane = a camera crane, an arm pivoting 0.7 m above its base with a mount hung under its end, unseen in the game: it comes with its Camera on the mount, looking out ahead (patch { armLength: metres from the pivot to the arm\'s end, 5 by default; armPitch: degrees, positive raises the end; armYaw: degrees round the base, positive to the left as an actor turns about Y; lockMountPitch / lockMountYaw: the mount tilts / swings with the arm, else it stays level / faces the base\'s −Z }; a Level Sequence keys its armLength, armPitch and armYaw tracks for a crane shot); bodyCapsule = an avatar\'s body capsule, its centre at its origin, its model under it (patch { character: { capsuleHeight, capsuleRadius } }); playerStart = where the player spawns; trigger = invisible volume that fires script events; constraint = a joint holding two bodies (actorA, actorB ids) or one to the world; particleEffect = plays a particle system (patch { system: "Effects/Fire.particles.json", autoActivate, parameters }); ambientSound = plays a sound where it stands (patch { sound: "Audio/Wind.ogg", autoActivate, loop, volume, pitch, group, attenuation: { radius, falloffDistance, curve, shape } }); audioVolume = a box of reverb and muffling walls (patch { extent, priority, reverb: { volume, decayTime }, ambientZone }); fogSphere = a ball of fog, seen in the game: its radius is 5 m times its largest scale (patch { radialDensity, heightDensity, heightFalloff, heightOffset, scatteringDistribution, albedo: "#rrggbb", emissive: "#rrggbb", emissiveIntensity, startDistance, sortPriority }; level.actorSchema { kind: "fogSphere" } says each); planarReflection = a mirror, for a floor, a pool or a window, seen in the game: it reflects on the side of its up (+Y), 20 m each way along its X and Z times its scale; put it on the surface, whose material must be smooth to show it (patch { hiddenActors: ["id", …] left out of its image, the water plane usually, screenPercentage: 25 to 100, normalDistortionStrength, prefilterRoughness… }; level.actorSchema { kind: "planarReflection" } says each); cubeCapture = the reflections of a room, seen in the game on its shiny and rough surfaces: a box whose half sizes are the scale, in metres, or patch { shape: "sphere", influenceRadius } (also boxTransitionDistance, brightness, captureOffset; one per room, its box on the walls; the engine captures it on its own, viewport.captureReflections does it again at once; level.actorSchema { kind: "cubeCapture" } says each); water = a water, seen and floated in, in the game: a clear lake 20 m square by default, its surface at the actor\'s height, which must stand above a floor to show it; water.applyPreset { preset: stream | lake | sea | murky } gives it another look; the first one of a scene turns on the light patterns on the floor and the small ripples (the engine settings thinWaterCaustics and thinWaterRipples), which need a sun that casts shadows (patch { width, length, tint: "#rrggbb", visibility, cloudiness, waveHeight, waveLength, waveDirection, current… }; a mesh floats when its physics is "dynamic" and it is lighter than the water; one water alone per scene floats bodies, the highest overlapPriority; level.actorSchema { kind: "water" } says each); waterExclusion = a dry box in the water, for the inside of a boat: its sides in metres are its scale; hang it under the boat with parentId (patch { mode: allExceptListed | onlyListed, waters: ["id", …] }); sequencePlayer = plays a Level Sequence in this scene, unseen in the game (patch { sequence: "Sequences/Intro.seq.json", when: start | trigger | event | script, trigger: a trigger actor\'s id, event, loop, playRate, pauseAtEnd, lockControls, hidePlayer, hideHud, carryOver, skipKey: "Space", atEnd: nothing | openScene | playSequence, endScene: { scene, start }, endSequence, bindings: { bindingId: actorId } }; level.actorSchema { kind: "sequencePlayer" } says each)',
    ),
  shape: Shape.optional().describe('For kind mesh'),
  light: LightType.optional().describe('For kind light'),
  name: z.string().optional(),
  parentId: z.string().nullable().optional(),
  position: Vec3.optional(),
  rotation: Vec3.optional().describe('Degrees'),
  scale: Vec3.optional(),
  patch: z
    .record(z.string(), z.unknown())
    .optional()
    .describe(
      'Any other actor field, e.g. { material: { color: "#ff0000" }, physics: "dynamic", size: { width: 2 } }',
    ),
})
type NewActor = z.infer<typeof NewActor>

/** A new actor as `input` asks it, the settings of its engine-object components checked first. */
export function makeActor(input: NewActor): Actor {
  const { patch, asked } = askedPatch(input.patch ?? {})
  checkComponents(asked)
  const actor = createActor(input.kind, {
    shape: input.shape,
    light: input.light,
    name: input.name,
  })
  const transform: Transform = {
    position: input.position ?? actor.transform.position,
    rotation: input.rotation ?? actor.transform.rotation,
    scale: input.scale ?? actor.transform.scale,
  }
  return patchedActor(actor, { ...patch, transform, parentId: input.parentId ?? null })
}

/**
 * A new actor and what it comes with: a camera rig its camera, on its mount, ready to film — in a
 * scene, and in a Level Sequence that carries it (`levelSequence.spawn`).
 */
export const comingWith = (actor: Actor): Actor[] =>
  isCameraRig(actor) ? [actor, rigCamera(actor)] : [actor]

/**
 * The actor `input` asks for, made, added to the level document `key`, one step of its history,
 * and selected: what `level.addActor` does to the document edited, and a compiled model landing in
 * the scene behind a Level Sequence's stage (`compile/jobs.ts`).
 */
export function addActorIn(key: string, input: NewActor): Actor {
  const actor = makeActor(input)
  editLevelDocument(
    key,
    `add:${actor.id}`,
    level => addActors(litForWater(level, [actor]), comingWith(actor)),
    false,
  )
  selectActors([actor.id])
  return actor
}

/** Three axes, each a number or null for "keep this one". */
const AxisTriple = z.tuple([z.number().nullable(), z.number().nullable(), z.number().nullable()])
type AxisTriple = z.infer<typeof AxisTriple>

const withAxes = (from: Vec3, given: AxisTriple | undefined): Vec3 =>
  given ? [given[0] ?? from[0], given[1] ?? from[1], given[2] ?? from[2]] : from

const summary = (actor: Actor) => ({
  id: actor.id,
  name: actor.name,
  kind: actor.kind,
  parentId: actor.parentId,
})

/** The actor `id` of the open scene and its component `componentId`, or why there is none. */
function heldComponent(id: string, componentId: string) {
  const actor = requireActor(id)
  const held = actor.components.find(c => c.id === componentId)
  if (!held) throw new Error(`No component ${componentId} on ${actor.name}`)
  return { actor, held }
}

/**
 * The kinds of the open scene's actors `ids`, those it holds: what an edit of theirs is of, its
 * modules read off them (`modulesOfEdit`).
 */
function kindsOf(ids: readonly string[]): ActorKind[] {
  const level = useLevelStore.getState().level
  if (!level) return []
  const byId = actorsById(level)
  return ids.flatMap(id => byId.get(id)?.kind ?? [])
}

export const LEVEL_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'level.get',
    title: 'actions.level.get',
    description:
      'Returns the open scene as JSON (settings and every actor with its transform, material, components), its file path, the selected actor ids and the held axes (level.holdAxis).',
    input: z.object({}),
    risk: 'read',
    unavailable: noLevelOpen,
    run: () => {
      const { path, level: open, selection, lockedAxes } = useLevelStore.getState()
      return { path, selection, lockedAxes, level: open }
    },
  }),
  defineAction({
    name: 'level.find',
    title: 'actions.level.find',
    description:
      "Find in Level: lists the actors matching every part given — a name (substring, any case), a tag, a kind, a property (dotted path into the actor as level.get shows it: 'material.color', 'size.radius', 'engine.light.intensity'; '*' stands for any key or index, 'components.*.props.source'), a value (equal number or boolean; a string matches any case as a substring — at `property`, or in any field when no property is given), a text (substring of any text the actor holds: name, tags, paths, script sources). A property alone finds the actors that have it. Returns id, name, kind, parentId and position for each, and the value held at `property` when one is asked. Select them with level.select.",
    input: z.object({
      name: z.string().optional(),
      tag: z.string().optional(),
      kind: z.enum(KINDS).optional(),
      property: z.string().min(1).optional().describe("Dotted path, e.g. 'material.color'"),
      value: z.union([z.string(), z.number(), z.boolean()]).optional(),
      text: z.string().min(1).optional().describe('Found in any text field of the actor'),
    }),
    risk: 'read',
    unavailable: noLevelOpen,
    run: query =>
      requireLevel()
        .actors.filter(actor => actorMatches(actor, query))
        .map(actor => ({
          ...summary(actor),
          position: actor.transform.position,
          ...(query.property ? { value: actorProperty(actor, query.property) } : {}),
        })),
  }),
  defineAction({
    name: 'level.addActor',
    title: 'actions.level.addActor',
    description:
      "Adds one actor to the open scene and selects it. Returns its id — and, for a camera rail or crane, the camera it comes with (`camera`). Units are metres and degrees; y is up. Refused, as every edit of the scene is, while the tab in front is a Level Sequence's showing a stage of its own: there, Place Actors and the Place menu place the sequence's own actor (levelSequence.spawn).",
    input: NewActor,
    risk: 'edit',
    unavailable: noLevel,
    module: modulesOfNew,
    run: input => {
      const actor = addActorIn(useLevelStore.getState().document, input)
      const level = requireLevel()
      const camera = isCameraRig(actor) && level.actors.find(one => one.parentId === actor.id)
      return {
        ...summary(actorById(level, actor.id) ?? actor),
        ...(camera && { camera: summary(camera) }),
      }
    },
  }),
  defineAction({
    name: 'level.addActors',
    title: 'actions.level.addActors',
    description:
      'Adds several actors in one undo step (build a whole scene at once). Each item takes the same fields as level.addActor. Returns their ids in order, a camera rail or crane followed by the camera it comes with.',
    input: z.object({ actors: z.array(NewActor).min(1).max(500) }),
    risk: 'edit',
    unavailable: noLevel,
    module: ({ actors }) => actors.flatMap(actor => modulesOfNew(actor)),
    run: ({ actors }) => {
      const made = actors.flatMap(input => comingWith(makeActor(input)))
      editLevel(`addMany:${made[0]?.id}`, current => addActors(litForWater(current, made), made))
      return made.map(summary)
    },
  }),
  defineAction({
    name: 'level.updateActor',
    title: 'actions.level.updateActor',
    description:
      "Changes fields of an actor (`id`), or of several at once (`ids`, the same patch on each, one undo step): name, visible, tags, size, physics, mass; a mesh's material { kind: standard | physical | basic | lambert | phong | toon | shadow, color, roughness, metalness, emissive, opacity, map, normalMap, roughnessMap, metalnessMap, aoMap, emissiveMap (project image paths), where its maps go: uvMode (stretch: once over each face, as without one; repeat: tilesPerMetre times per metre of the shape; world: tilesPerMetre times per metre of the world, the pattern continuing from one object to the next and keeping its size when the object is scaled), tilesPerMetre, uvOffsetU and uvOffsetV (a slide, in repeats: 0.5 is half a picture), uvRotation (degrees about the middle of the picture), physical transmission / ior / thickness / clearcoat / sheen / specularIntensity and their maps }; a light's light (directional | point | spot | rectArea | ambient | hemisphere), color, intensity (lux for directional; for point, spot and rectArea in engine.light.intensityUnits, candelas on a new light, the engine's unitless scale when unset), distance, angle, innerAngle, iesProfile (a project .ies file: the measured shape of a point or spot light), sourceTexture (a project image a rectangle light is multiplied by); a camera's projection, fov, orthoHeight, near, far, zoom, overscan (0-1: it draws that much wider than its field), constrainAspectRatio (its picture keeps aspectRatio, black bars around it), aspectRatio (width over height, 16:9 by default), main; a perspective camera's lens, cine { … }: the engine's film camera fields by their names (engine.schema filmCamera=true: focalLength in mm — named, the vertical fov follows from it and sensorHeight, a constrained picture keeping the film's shape; null takes it off, fov rules again —, aperture, focusDistance in m, sensorWidth and sensorHeight in mm, the lens' limits, squeezeFactor, bladeCount, cropAspectRatio) and focusMethod (doNotOverride by default: the level's depth of field; manual; disable; tracking, the editor's: focusActor, an actor id of the scene, kept in focus), merged field by field, a field given null taken off; focusOffset (in the tracked actor's frame) and focusSmoothing (how fast a tracked distance eases, 0 at once) beside it, and focusPlane (the editor's aid: a see-through plane at the distance in focus, in its viewport alone) with focusPlaneColor; while the camera is the view — the game's camera, a sequence's camera cut — its lens drives the world's depth of field over the level's; its own post-process: camera.setPostProcess; an arm camera's character, the arm's engine fields, by name (engine.schema objects=character, arm…; level.actorSchema), hung where it stands; a camera rail's points (the whole list, at least two), mountPosition (0 to 1 along it, by length) and lockOrientation; a camera crane's armLength, armPitch, armYaw, lockMountPitch and lockMountYaw; an avatar capsule's character { capsuleHeight, capsuleRadius }; a sequence player's sequence, when, trigger, event, loop, playRate, pauseAtEnd, lockControls, hidePlayer, hideHud, carryOver, skipKey, atEnd, endScene, endSequence and bindings ({ bindingId: actorId }, merged: an override given null is taken off). Nested objects (transform, material, size, character, cine) merge one level deep, and a nested field set to null is cleared (a map taken off). level.actorSchema lists every field with its bounds. Engine fields beyond these: engine.setActorFields.",
    input: z.object({
      id: z.string().optional(),
      ids: z
        .array(z.string())
        .min(1)
        .optional()
        .describe('Several actors given the same patch, one undo step (Details multi-selection)'),
      patch: ActorPatch,
    }),
    risk: 'edit',
    unavailable: noLevel,
    module: ({ id, ids, patch }) => modulesOfEdit(kindsOf(ids ?? (id ? [id] : [])), patch),
    run: ({ id, ids, patch }) => {
      const chosen = ids ?? (id ? [id] : [])
      if (chosen.length === 0) throw new Error('Give id or ids')
      const { patch: stored, asked } = askedPatch(patch, () =>
        chosen.map(one => requireActor(one).components),
      )
      checkComponents(asked)
      const next = editLevel(
        `update:${chosen.join(',')}:${Object.keys(patch).join(',')}`,
        current =>
          patchActors(
            current,
            chosen.map(one => [one, stored]),
          ),
      )
      if (chosen.length === 1) return actorById(next, chosen[0] ?? '')
      const byId = actorsById(next)
      return chosen.map(one => byId.get(one))
    },
  }),
  defineAction({
    name: 'level.setMachine',
    title: 'actions.level.setMachine',
    // A vehicle or an aircraft is a body the physics drives.
    module: 'physics',
    description:
      "Makes dynamic meshes (`id`, or `ids`: one undo step) the machine the vehicle or aircraft mode plays when the scene's player.avatar names it, Details › Physics › Machine: car, motorcycle or tracked — the engine's vehicle, its fields engine.setActorFields target vehicle sets (wheels: the names of the body's children that are its wheels; the engine, gearbox, suspension, steering and brakes of engine.schema objects=vehicle, each kind starting as its own machine, engine.schema vehicleKinds) —, aircraft — the editor's flight model, its fields the actor's aircraft (level.updateActor { aircraft: { maxThrust, wingArea, stallAngle, agility, drag } }) — or none. A vehicle made another kind keeps its wheels and the fields that kind reads; an aeroplane its flight model.",
    input: z.object({
      id: z.string().optional(),
      ids: z.array(z.string()).min(1).optional().describe('Several actors, one undo step'),
      machine: z
        .string()
        .describe(
          'none, a kind of engine.schema vehicleKinds (car, motorcycle, tracked), or aircraft',
        ),
    }),
    risk: 'edit',
    unavailable: noLevel,
    run: async ({ id, ids, machine }) => {
      const chosen = ids ?? (id ? [id] : [])
      if (chosen.length === 0) throw new Error('Give id or ids')
      const within = editContext()
      const { vehicleKinds } = await loadEngineSchema()
      const known = machinesOf(Object.keys(vehicleKinds))
      if (!known.includes(machine))
        throw new Error(`No machine ${machine}: give one of ${known.join(', ')}`)
      const ignoredBy = (kind: string) => vehicleKinds[kind]?.ignored ?? {}
      const next = within(() =>
        editLevel(`machine:${chosen.join(',')}`, current => {
          const held = actorsById(current)
          const missing = chosen.find(one => !held.has(one))
          if (missing) throw new Error(`No actor with id ${missing}`)
          return {
            ...current,
            actors: current.actors.map(actor =>
              chosen.includes(actor.id) ? machined(actor, machine, ignoredBy) : actor,
            ),
          }
        }),
      )
      return chosen.map(one => actorById(next, one))
    },
  }),
  defineAction({
    name: 'level.actorSchema',
    title: 'actions.level.actorSchema',
    description:
      'The JSON schema of every actor kind (mesh, light, camera, group, playerStart, trigger, model, sequencePlayer…): each field level.addActor and level.updateActor take, with its bounds and meaning.',
    input: z.object({ kind: z.enum(KINDS).optional().describe('Only this kind') }),
    risk: 'read',
    run: ({ kind }) => {
      const schema = z.toJSONSchema(Actor, { io: 'input', unrepresentable: 'any' })
      const kinds = 'oneOf' in schema && Array.isArray(schema.oneOf) ? schema.oneOf : [schema]
      return kind ? kinds.find(one => JSON.stringify(one).includes(`"const":"${kind}"`)) : schema
    },
  }),
  defineAction({
    name: 'level.setTransform',
    title: 'actions.level.setTransform',
    description:
      'Moves, rotates (degrees) or scales actors: `id`, or every actor of `ids` at once (one undo step). Omitted parts, and an axis given as null, stay as they are: `position: [null, 2, null]` puts the actors at one height and keeps their columns. Axes held with level.holdAxis keep their value. Transforms are relative to the parent actor.',
    input: z.object({
      id: z.string().optional(),
      ids: z.array(z.string()).min(1).optional().describe('Several actors; wins over id'),
      position: AxisTriple.optional(),
      rotation: AxisTriple.optional(),
      scale: AxisTriple.optional(),
    }),
    risk: 'edit',
    unavailable: noLevel,
    run: ({ id, ids, position, rotation, scale }) => {
      const chosen = ids ?? (id ? [id] : [])
      if (chosen.length === 0) throw new Error('Give id or ids')
      const { lockedAxes } = useLevelStore.getState()
      const moves = new Map<string, Transform>()
      for (const one of chosen) {
        const from = requireActor(one).transform
        const next: Transform = {
          position: withAxes(from.position, position),
          rotation: withAxes(from.rotation, rotation),
          scale: withAxes(from.scale, scale),
        }
        moves.set(one, withoutLockedAxes(lockedAxes, one, from, next))
      }
      editLevel(`transform:${chosen.join(',')}`, current => setTransforms(current, moves))
      return chosen.length === 1 ? moves.get(chosen[0] ?? '') : Object.fromEntries(moves)
    },
  }),
  defineAction({
    name: 'level.holdAxis',
    title: 'actions.level.holdAxis',
    description:
      'Holds one axis of an actor still, or lets it go (the Details panel padlocks): a held axis keeps its value against level.setTransform, the panel and the viewport handles. Changes no document; level.get lists the held axes.',
    input: z.object({
      id: z.string(),
      channel: z.enum(['position', 'rotation', 'scale']),
      axis: z.enum(['x', 'y', 'z']),
      held: z.boolean(),
    }),
    risk: 'read',
    unavailable: noLevel,
    run: ({ id, channel, axis, held }) => {
      requireActor(id)
      holdAxis({ actorId: id, channel, axis }, held)
      return { lockedAxes: useLevelStore.getState().lockedAxes }
    },
  }),
  defineAction({
    name: 'level.removeActors',
    title: 'actions.level.removeActors',
    description: 'Deletes actors and everything under them. Undoable. Defaults to the selection.',
    input: z.object({ ids: z.array(z.string()).optional() }),
    risk: 'edit',
    unavailable: noLevel,
    run: ({ ids }) => {
      const chosen = ids ?? useLevelStore.getState().selection
      if (!chosen.length) throw new Error('Nothing to delete: give ids or select actors')
      editLevel(`remove:${chosen.join(',')}`, current => removeActors(current, chosen))
      return { removed: chosen }
    },
  }),
  defineAction({
    name: 'level.duplicate',
    title: 'actions.level.duplicate',
    description:
      'Copies actors (and their children) under the same parent and at the very same place, and selects the copies. `offset` (metres) nudges them. Defaults to the selection. Refused, as level.addActor, when one of them is of a kind of an engine module the project switched off (modules.list).',
    input: z.object({ ids: z.array(z.string()).optional(), offset: Vec3.optional() }),
    risk: 'edit',
    unavailable: noLevel,
    // The kinds of what it makes: the actors chosen and all under them (`modulesOfDuplicate`).
    module: ({ ids }) => {
      const { level, selection } = useLevelStore.getState()
      return level ? modulesOfDuplicate(level, ids ?? selection) : []
    },
    run: ({ ids, offset }) => {
      const chosen = ids ?? useLevelStore.getState().selection
      if (!chosen.length) throw new Error('Nothing to duplicate')
      let copies: string[] = []
      editLevel(`duplicate:${Date.now()}`, current => {
        const result = duplicateActors(current, chosen, offset)
        copies = result.ids
        return result.level
      })
      selectActors(copies)
      return { ids: copies }
    },
  }),
  defineAction({
    name: 'level.reparent',
    title: 'actions.level.reparent',
    description:
      'Moves actors under another actor (parentId) or back to the root (null), after its other children; the new parent stays where it is. Children follow their parent. Use level.reorder for a given place.',
    input: z.object({ ids: z.array(z.string()).min(1), parentId: z.string().nullable() }),
    risk: 'edit',
    unavailable: noLevel,
    run: ({ ids, parentId }) => {
      editLevel(`reparent:${ids.join(',')}`, current => reparent(current, ids, parentId))
      return { ids, parentId }
    },
  }),
  defineAction({
    name: 'level.reorder',
    title: 'actions.level.reorder',
    description:
      'Moves actors to a place among the children of parentId (null: the root), as dropping them between two Outliner rows does: index 0 is first, and counts those children once the moved actors have left them. The actors land together, in the order given; children follow their parent. One undo step.',
    input: z.object({
      ids: z.array(z.string()).min(1),
      parentId: z.string().nullable(),
      index: z.number().int().min(0),
    }),
    risk: 'edit',
    unavailable: noLevel,
    run: ({ ids, parentId, index }) => {
      editLevel(`reorder:${Date.now()}`, current => reorderActors(current, ids, parentId, index))
      return { ids, parentId, index }
    },
  }),
  defineAction({
    name: 'level.group',
    title: 'actions.level.group',
    description:
      'Puts actors under a new empty group actor (the Outliner’s Group, ⌘G), so moving the group moves them all. The group goes under their parent when they share one, at the root otherwise; the actors keep their place. Defaults to the selection; selects the group. One undo step. Returns the group id.',
    input: z.object({
      ids: z.array(z.string()).min(1).optional(),
      name: z.string().min(1).optional().describe('Defaults to "Group"'),
    }),
    risk: 'edit',
    unavailable: noLevel,
    run: ({ ids, name }) => {
      const chosen = ids ?? useLevelStore.getState().selection
      if (!chosen.length) throw new Error('Nothing to group: give ids or select actors')
      const group = createActor('group', { name })
      editLevel(`group:${group.id}`, current => groupActors(current, chosen, group))
      selectActors([group.id])
      return summary(actorById(requireLevel(), group.id) ?? group)
    },
  }),
  defineAction({
    name: 'level.ungroup',
    title: 'actions.level.ungroup',
    description:
      "Takes the children of group actors out, into the group's parent and at its place, then deletes the groups. The children stay where they stand in the world. Defaults to the selection (actors that are not groups are skipped); selects the freed children. One undo step.",
    input: z.object({ ids: z.array(z.string()).min(1).optional() }),
    risk: 'edit',
    unavailable: noLevel,
    run: ({ ids }) => {
      const chosen = ids ?? useLevelStore.getState().selection
      const groups = chosen.filter(id => actorById(requireLevel(), id)?.kind === 'group')
      if (!groups.length) throw new Error('Nothing to ungroup: give or select group actors')
      let freed: string[] = []
      editLevel(`ungroup:${groups.join(',')}`, current => {
        const result = ungroupActors(current, groups)
        freed = result.ids
        return result.level
      })
      selectActors(freed)
      return { ids: freed }
    },
  }),
  defineAction({
    name: 'level.select',
    title: 'actions.level.select',
    description:
      'Selects actors in the editor (Details panel and handles follow). mode: replace (default), add or toggle. Changes no document.',
    input: z.object({
      ids: z.array(z.string()),
      mode: z.enum(['replace', 'add', 'toggle']).optional(),
    }),
    risk: 'read',
    unavailable: noLevel,
    run: ({ ids, mode }) => {
      selectActors(ids, mode)
      return { selection: useLevelStore.getState().selection }
    },
  }),
  defineAction({
    name: 'level.selectAll',
    title: 'actions.level.selectAll',
    description: 'Selects every actor of the scene.',
    input: z.object({}),
    risk: 'read',
    unavailable: noLevel,
    run: () => selectActors(requireLevel().actors.map(a => a.id)),
  }),
  defineAction({
    name: 'level.deselect',
    title: 'actions.level.deselect',
    description: 'Clears the selection.',
    input: z.object({}),
    risk: 'read',
    unavailable: noLevel,
    run: () => selectActors([]),
  }),
  defineAction({
    name: 'level.updateSettings',
    title: 'actions.level.updateSettings',
    description: `Changes the scene settings: sky (true or false for every part, or { ${SKY_PARTS.join(', ')} }, each true, false or its fields: false forgets a part's fields; clouds are drawn only while the atmosphere is on), background (#rrggbb, drawn where the atmosphere part is off), skybox (what hangs behind the scene, by project path, or null for nothing: a sky document, a ${SKYBOX_EXTENSION} in the skyboxes folder such as Skyboxes/Dusk${SKYBOX_EXTENSION}, with its grading, sun, intensity and whether its picture shows, or a picture (an .exr too) or a 360° video (${VIDEO_EXTENSIONS.join(', ')}) as it is; any other file is refused, a ${SKYBOX_EXTENSION} anywhere else being a model. Hung where nothing hung, without sky in the same call: while one of the parts a picture stands for, ${Object.keys(REPLACED_BY_PICTURE).join(', ')}, is drawn, it goes behind that physical sky, its clouds and fog drawn over it, and no part changes; with none drawn, it stands alone and the sky light turns on with its fields. To stand a picture alone over a physical sky, give sky with those parts false in the same call as the skybox, new or the one hanging: each part the call turns off, and a sky light it turns on, is kept as it stood, fields included, in skyAside beside what is already there. While a picture hangs, a part kept there that sky turns back on, in any call, one taking the picture down included, gets its kept fields when given as true or {} and leaves skyAside. Taken down with null, each part kept there comes back exactly as it stood unless it was turned on or off while the picture hung (a sky light the picture turned on goes off, however tuned) or the same call gives sky, and skyAside empties; replacing what hangs without sky leaves the parts and skyAside as they are. The sky light takes its radiance from the picture; the module's sun, when on, is the one sun and the document's stands aside), gravity (m/s² downward, 9.81 Earth's: the one gravity the level is played with — the engine's physics world options take none), player (merged into the scene's: only the fields given change — avatar on foot the avatar file the scene plays (Avatars/<Name>.avatar.json, spawned at its Player Start; absent: the project's), mode firstPerson, thirdPerson, topDown, vehicle or aircraft — those two with avatar the name of the actor driven or flown, a vehicle or an aeroplane level.setMachine made it; on foot, character the engine's character fields by name (engine.schema objects=character), each in the engine's units, radians for an angle, merged field by field, a field given null taking the project's again; turnSpeed; start the label of the Player Start the game begins at; camera the chase camera of a vehicle or an aircraft { distance, height, pitch (degrees, absent: the nose's), lag (seconds), collision } — on foot the camera stands where the Player Start's camera actor sits, which sets the arm's length, offset and tilt), killZ (the height below which a falling player goes back to the start), gui (the .ui.json interfaces shown from the start, bottom first; [] for none), controls (the player's .input.json control map; null for the built-in keys). The mode, the character, the turn, gui and controls are the project's game mode (project.update game) wherever the scene holds none: inherit lists those the scene gives back to the project, after the rest of the call. post (the picture: exposure, toneMapping, vignette, sharpness, bloom, bloomKernel, motionBlur, depthOfField, materials) is written whole — bloomKernel, by project path, the picture of how a point of light spreads that bloom's method convolution needs —; one that changes or takes away its bloom, its kernel, its motionBlur or its depthOfField is refused while the project switches the effects module off.`,
    // `skyAside` is `updateSettings`' own bookkeeping (`withSkyParts`), written as something hangs
    // and comes down, whoever writes the settings.
    input: LevelSettings.omit({ skyAside: true })
      .partial()
      .extend({
        // An agent's moves by their old names are read as the character's fields they are now.
        player: z.preprocess(upgradedPlayer, PlayerPatch).optional(),
        inherit: z
          .array(GameModeField)
          .optional()
          .describe("Fields given back to the project's game mode"),
      }),
    risk: 'edit',
    unavailable: noLevel,
    // Each setting of a module's (`moduleOfSetting`: the gravity, the sky's), the effects of the
    // picture it changes (`modulesOfPost`: a bloom, a motion blur, a depth of field), and a machine
    // played.
    module: ({ player, post, ...patch }) => [
      ...Object.keys(patch).map(moduleOfSetting),
      ...(post === undefined
        ? []
        : modulesOfPost(useLevelStore.getState().level?.settings.post, post)),
      moduleOfPlayerMode(player?.mode),
    ],
    run: ({ inherit, ...patch }) => {
      if (patch.skybox && !canHang(patch.skybox))
        throw new Error(
          `A level hangs a sky document (a ${SKYBOX_EXTENSION} in the skyboxes folder), a picture or a video: ${patch.skybox} is none of these`,
        )
      return editLevel(
        `settings:${[...Object.keys(patch), ...(inherit ?? [])].join(',')}`,
        current => {
          const next = updateSettings(current, patch)
          return inherit ? { ...next, settings: inheriting(next.settings, inherit) } : next
        },
      ).settings
    },
  }),
  defineAction({
    name: 'level.addComponent',
    title: 'actions.level.addComponent',
    description:
      'Adds a behaviour to an actor. script: props.source is a project path to a .ts script (Scripts/X.ts) plus the script props; rotator: props.speed [x,y,z] deg/s; oscillator: props.offset [x,y,z] m, swung to either side of its place, and props.period, seconds for one full round trip (0 or less falls back to 2); streamingSource: during the game, the cells of a scene built as a world load around the actor as around the camera, the actor staying loaded, out of the streaming and HLOD of the scene; props are the settings of an engine streaming source, listed with their ranges and defaults by engine.schema { objects: "streamingSource" }, each checked as written, any unset keeping the engine default. Returns the component id.',
    input: z.object({
      id: z.string(),
      type: ComponentType,
      props: z.record(z.string(), z.unknown()).optional(),
    }),
    risk: 'edit',
    unavailable: noLevel,
    run: ({ id, type, props = {} }) => {
      // Refused before its settings: an id that names no actor.
      const actor = requireActor(id)
      const own = storedProps(type, props)
      checkComponents([{ type, props: own }])
      // `as`: validated by patchActor below.
      const component = createComponent(type, own as Record<string, never>)
      editLevel(`component:${id}`, current =>
        patchActor(current, id, { components: [...actor.components, component] }),
      )
      return component
    },
  }),
  defineAction({
    name: 'level.updateComponent',
    title: 'actions.level.updateComponent',
    description:
      'Changes a component of an actor: enabled, or props merged over the current ones. On a component whose props are engine settings (streamingSource), a prop set to null is taken out, back to the engine default.',
    input: z.object({
      id: z.string(),
      componentId: z.string(),
      enabled: z.boolean().optional(),
      props: z.record(z.string(), z.unknown()).optional(),
    }),
    risk: 'edit',
    unavailable: noLevel,
    run: ({ id, componentId, enabled, props = {} }) => {
      const { actor, held } = heldComponent(id, componentId)
      const merged = storedProps(held.type, { ...held.props, ...props })
      // A setting given back as held is not refused for one the engine has dropped since.
      checkComponents([{ type: held.type, props: changedProps(held.props, merged) }])
      const changed = { ...held, enabled: enabled ?? held.enabled, props: merged }
      const components = actor.components.map(c => (c === held ? changed : c))
      editLevel(`componentEdit:${componentId}`, current => patchActor(current, id, { components }))
      return changed
    },
  }),
  defineAction({
    name: 'level.removeComponent',
    title: 'actions.level.removeComponent',
    description: 'Removes a component from an actor.',
    input: z.object({ id: z.string(), componentId: z.string() }),
    risk: 'edit',
    unavailable: noLevel,
    run: ({ id, componentId }) => {
      const actor = requireActor(id)
      editLevel(`componentRemove:${componentId}`, current =>
        patchActor(current, id, { components: actor.components.filter(c => c.id !== componentId) }),
      )
    },
  }),
  defineAction({
    name: 'level.undo',
    title: 'actions.level.undo',
    description: `Undoes the last edit of the scene (⌘Z). While a Level Sequence's tab is open with the scene, the scene and that sequence share ⌘Z: the most recent step of the two histories is undone, whichever tab is in front, and \`history\` says which ("${SCENE_HISTORY}" or the sequence's path), as levelSequence.undo does.`,
    input: z.object({}),
    risk: 'edit',
    unavailable: noLevel,
    run: () => {
      const joint = jointMove('undo', SCENE_HISTORY)
      return joint ? { undone: joint.moved, history: joint.history } : { undone: undoLevel() }
    },
  }),
  defineAction({
    name: 'level.redo',
    title: 'actions.level.redo',
    description: `Redoes the last undone edit of the scene (⇧⌘Z). While a Level Sequence's tab is open with the scene, the step redone is the one undone last of the two histories, the scene's and that sequence's, and \`history\` says which ("${SCENE_HISTORY}" or the sequence's path).`,
    input: z.object({}),
    risk: 'edit',
    unavailable: noLevel,
    run: () => {
      const joint = jointMove('redo', SCENE_HISTORY)
      return joint ? { redone: joint.moved, history: joint.history } : { redone: redoLevel() }
    },
  }),
  defineAction({
    name: 'level.save',
    title: 'actions.level.save',
    description: 'Saves the open scene to its file.',
    input: z.object({}),
    risk: 'files',
    unavailable: noScene,
    run: async () => ({ path: await saveLevel() }),
  }),
  defineAction({
    name: 'level.saveAs',
    title: 'actions.level.saveAs',
    description:
      'Saves the open scene under a new name, as <name>.scene.json in the folder of the scenes role (Scenes by default, found by its role marker), and switches to it.',
    input: z.object({ name: z.string().min(1) }),
    risk: 'files',
    unavailable: noScene,
    run: async ({ name }) => ({ path: await saveLevelAs(name) }),
  }),
  defineAction({
    name: 'level.create',
    title: 'actions.level.create',
    description:
      "Creates a scene file <name>.scene.json in the folder of the scenes role (Scenes by default, found by its role marker, laid down if missing) or in folder, and opens it (unless open is false). Empty without a template, playing the project's game mode (project.update game); with one (see project.templates: empty, basic, firstPerson, thirdPerson, topDown, car, plane…) it is that template's scene, holding as its own what it plays differently from the project (a car scene in a project played on foot stays a car), and the scripts and assets it needs are added to the project where missing, each in the folder of its role. Opened, it replaces the open scene, whose unsaved work is settled first: a person is asked, an agent passes saveFirst or discardUnsaved, or is refused. A Level Sequence open stays open: its tab then shows the new scene's world if it works with that scene, else a stage of its own.",
    input: LeavingAnswer.extend({
      name: z
        .string()
        .min(1)
        .optional()
        .describe(
          `The scene's name, and its file's. ${UNNAMED} Without a template either, it is named after the kind (« Scène » in French).`,
        ),
      template: z.string().optional().describe('A project template id, e.g. "basic"'),
      folder: folderField('scenes'),
      open: z.boolean().optional(),
    }),
    risk: 'files',
    unavailable: noProject,
    run: async ({ name, saveFirst, discardUnsaved, ...rest }, source) => {
      const answer = { saveFirst, discardUnsaved }
      // Unnamed: its template's words (« Monde ouvert »), else the kind's own (« Scène »).
      const stem = rest.template
        ? templateStem('level', rest.template)
        : safeFileName(i18n.t('documents.kinds.level'))
      const path = await createLevelFile(name, { ...rest, stem }, () =>
        settleLeaving(source, answer, isScene),
      )
      return path === null ? KEPT : { path }
    },
  }),
  defineAction({
    name: 'level.open',
    title: 'actions.level.open',
    description:
      'Opens a scene file of the project in the scene editor. The open scene’s unsaved work is settled first: a person is asked, an agent passes saveFirst (save it, as ⌘S) or discardUnsaved, or is refused. A Level Sequence open stays open with its own work: its tab then shows this scene’s world if it works with it (its working scene, levelSequence.link), else a stage of its own.',
    input: LeavingAnswer.extend({ path: z.string() }),
    risk: 'files',
    unavailable: noProject,
    run: async ({ path, ...answer }, source) => {
      const open = await openLevelFile(path, () => settleLeaving(source, answer, isScene))
      return open ? { path, name: open.name, actors: open.actors.length } : KEPT
    },
  }),
]
