import { z } from 'zod'
import { withProgress } from '@/features/compile/followJobs'
import { i18n } from '@/i18n/i18n'
import { modelNameOf } from '@/model/compiledModel'
import { defineAction, type ActionDef } from '@/core/actions/registry'
import { currentEditGesture, inEditGesture } from '@/core/gesture'
import { actorById } from '@/model/hierarchy'
import { replaceActor } from '@/model/edits'
import { Color, ModelAnimation, PLAY_RATE, type ActorOf } from '@/model/level'
import { animationModeOf } from '@/runtime/animation/modelAnimator'
import { useEditorStore } from '@/stores/editor'
import { editLevel, noLevel, requireLevel } from '@/stores/level'
import { noProject } from '@/stores/project'
import { showCharacterAnimation } from '@/features/shell/dialogStore'
import { openDocument } from '@/features/shell/documents'
import { readMotion } from '@/runtime/animation/motionGlb'
import { defined } from '@shared/guards'
import {
  characterPreviewFor,
  characterViewOf,
  letGo,
  modelInfoOf,
  lookAt,
  nameMotion,
  retargetMany,
  retune,
  saveShown,
} from './characterDocs'
import { animationWaitsOn } from './characterNeeds'
import { ModelManifest, motionSourceOf, MotionSourceInput } from './motionSource'
import {
  importLibraryClip,
  libraryNames,
  writeNewMotion,
  ownClipsOf,
  projectMotions,
  storedClip,
} from './motionLibrary'
import { CHAIN_NAMES } from '@/runtime/animation/retargetChains'
import { HUMANOID_ROLES } from '@shared/domain/humanoid'
import {
  alignPose,
  applyProfile,
  autoMap,
  lockRole,
  mapBone,
  mapChain,
  mappingOf,
  resetPose,
  saveProfiles,
  setChain,
  setReferencePose,
  stepBack,
} from './characterMapping'
import { materialEdits, saveMaterials } from './materialEdits'
import { AlphaMode } from './materialValues'
import { profileEdits, readSavedProfiles } from './profileEdits'
import { inModelSourceTurn, restoreOriginal, rewriteSource } from './sourceFile'

const Unit = z.number().min(0).max(1)

/**
 * A skinned model's « Animation » category as actions: what a model actor plays — one clip
 * or its graph, looping, at a rate, from a position, with its notifies — the clips it can choose
 * from, AI Desktop Studio's animation library, and the viewport's Realtime.
 */

const CLIP_HELP =
  "a clip the model ships, by its name (model.listClips), a motion file of the project by its path ('Animations/Run.glb'), or a clip of the editor's animation library by its name (animation.library), copied into the project's Animations folder on the way"

function modelActor(id: string): ActorOf<'model'> {
  const actor = actorById(requireLevel(), id)
  if (!actor) throw new Error(`No actor with id ${id}`)
  if (actor.kind !== 'model') throw new Error(`${actor.name} is a ${actor.kind}, not a model`)
  return actor
}

const Notify = z.object({ clip: z.string(), at: z.number().min(0), name: z.string().min(1) })

const Model = ModelManifest.describe(
  "A compiled model, by its manifest (a model actor's source: Models/Hero/native/full/manifest.json)",
)

const Settings = {
  rootMotion: z
    .enum(['inPlace', 'travel'])
    .optional()
    .describe(
      "inPlace (default): the hips keep their ground position and only their height moves, the game walks the body; travel: they move as the clip moves them, in the tab's preview and in the file written. A model actor always plays a motion file in place",
    ),
  scale: z
    .number()
    .positive()
    .nullable()
    .optional()
    .describe(
      "Multiplies the hips' travel taken from the source, the limbs untouched: 2 doubles it; null: the torsos' ratio, hips to head (automatic)",
    ),
}

/** What `model.setAnimation` makes of one actor: its animation and graph with the fields given. */
function playedBy(
  actor: ActorOf<'model'>,
  given: {
    mode: ModelAnimation['mode'] | undefined
    clip: string | null | undefined
    stored: string | null | undefined
    graph: string | null | undefined
    fields: Partial<Omit<ModelAnimation, 'mode' | 'clip'>>
  },
): ActorOf<'model'> {
  const { mode, clip, stored, graph, fields } = given
  const next: ActorOf<'model'>['animation'] = {
    ...actor.animation,
    mode: mode ?? (graph ? 'graph' : stored ? 'asset' : animationModeOf(actor)),
    ...defined(fields),
  }
  if (stored === null) delete next.clip
  else if (stored !== undefined) next.clip = stored
  // A notify names its clip as `clip` does: the library clip it named is the project's copy now.
  if (typeof clip === 'string' && stored !== clip && next.notifies)
    next.notifies = next.notifies.map(one =>
      one.clip === clip ? { ...one, clip: stored ?? clip } : one,
    )
  const animator =
    graph === null
      ? undefined
      : graph === undefined
        ? actor.animator
        : { graph, body: actor.animator?.body ?? '' }
  return { ...actor, animation: next, animator }
}

const Side = z
  .enum(['source', 'target'])
  .describe(
    "source: the skeleton the motion shown was made for; target: the character's own skeleton",
  )

const Role = z.enum(HUMANOID_ROLES).describe('A humanoid role, VRM names (LeftUpperArm, Spine…)')

const Chain = z
  .enum(CHAIN_NAMES)
  .describe('Retarget chains: Spine, Neck, LeftArm, LeftLeg, LeftThumb… RightLittle')

const MAPPING_HINT =
  "Each edit is one undo step of the model's character tab (character.undo), shows the motion again through it, and stays a draft until character.saveProfile files it in the project (Data/SkeletonProfiles.json), where play mode and the exported game read it for every motion retargeted onto or from that skeleton."

/** The mapping after an edit, and whether the edit changed anything. */
const mapped = (model: string, changed: boolean) => ({ changed, ...mappingOf(model) })

const MAPPING_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'character.mapping',
    title: 'actions.character.mapping',
    description:
      "Reads the bone mapping of a model's character tab — AI Desktop Studio's « Correspondance des os »: for each humanoid role the source bone (the skeleton the motion shown was made for) and the target bone (the character's), the roles locked against « Auto », each side's bones, bones left out, retarget chains (start → end) and reference pose turns (degrees), the chain mapping (which source chain each target chain reads; absent: the same name, null: none), and whether the tab holds unsaved corrections.",
    input: z.object({ model: Model }),
    risk: 'read',
    unavailable: noProject,
    run: async ({ model }) => {
      await characterPreviewFor(model)
      return mappingOf(model)
    },
  }),
  defineAction({
    name: 'character.mapBone',
    title: 'actions.character.mapBone',
    description: `Pairs a bone by hand — ADS's mapping row: gives role to bone on one side (source or target); the bone that held the role loses it and is left out of name matching; bone '' unmaps the role. The role is locked against character.autoMap. ${MAPPING_HINT}`,
    input: z.object({
      model: Model,
      side: Side,
      role: Role,
      bone: z.string().describe("A bone of that side (character.mapping lists them); '' unmaps"),
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ model, side, role, bone }) =>
      mapped(model, await mapBone(model, side, role, bone)),
  }),
  defineAction({
    name: 'character.autoMap',
    title: 'actions.character.autoMap',
    description: `ADS's « Auto »: on both sides, each role the bone names spell is given back where no bone holds it — locked roles, roles already taken and bones already given one are left as they are. ${MAPPING_HINT}`,
    input: z.object({ model: Model }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ model }) => mapped(model, await autoMap(model)),
  }),
  defineAction({
    name: 'character.lockRole',
    title: 'actions.character.lockRole',
    description:
      "Locks a role of a character tab's mapping against character.autoMap, or unlocks it (ADS's padlock). A role paired by hand is locked already. Not an edit: the locks are forgotten when another motion is shown.",
    input: z.object({ model: Model, role: Role, locked: z.boolean() }),
    risk: 'read',
    unavailable: noProject,
    run: ({ model, role, locked }) => {
      lockRole(model, role, locked)
      return mappingOf(model)
    },
  }),
  defineAction({
    name: 'character.setReferencePose',
    title: 'actions.character.setReferencePose',
    description: `Turns one bone of a side's reference pose — ADS's « Pose de référence » (A / T alignment): the rest the transfer measures turns from, in degrees (x, y, z Euler, XYZ order; an axis not given keeps its angle); rotation null gives the bone back the file's rest. The file's skeleton is never changed. ${MAPPING_HINT}`,
    input: z.object({
      model: Model,
      side: Side,
      bone: z.string().min(1),
      rotation: z
        .object({ x: z.number().optional(), y: z.number().optional(), z: z.number().optional() })
        .nullable(),
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ model, side, bone, rotation }) =>
      mapped(model, await setReferencePose(model, side, bone, rotation)),
  }),
  defineAction({
    name: 'character.alignPose',
    title: 'actions.character.alignPose',
    description: `Aligns the reference pose automatically: turns each limb bone (shoulders, arms, legs, feet) of one side's reference pose to point where the other side's points at rest — an A-pose character aligned on a T-pose motion (side target, the default) or the motion on the character (side source). ${MAPPING_HINT}`,
    input: z.object({ model: Model, side: Side.default('target') }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ model, side }) => mapped(model, await alignPose(model, side)),
  }),
  defineAction({
    name: 'character.resetPose',
    title: 'actions.character.resetPose',
    description: `Gives one side's whole reference pose back the file's rest. ${MAPPING_HINT}`,
    input: z.object({ model: Model, side: Side }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ model, side }) => mapped(model, await resetPose(model, side)),
  }),
  defineAction({
    name: 'character.setChain',
    title: 'actions.character.setChain',
    description: `Sets a retarget chain of one side by hand: from start down to end, every bone between included (end must be under start). A target chain reads its source chain at the same fraction of its length, so a spine of five bones plays a spine of three. remove: true takes the chain away (its bones are paired by role alone); neither start nor remove gives back the chain the roles spell. ${MAPPING_HINT}`,
    input: z.object({
      model: Model,
      side: Side,
      chain: Chain,
      start: z.string().min(1).optional(),
      end: z.string().min(1).optional(),
      remove: z.boolean().optional(),
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ model, side, chain, start, end, remove }) => {
      if ((start === undefined) !== (end === undefined)) throw new Error('Give start and end')
      const bones = remove ? null : start && end ? { start, end } : undefined
      return mapped(model, await setChain(model, side, chain, bones))
    },
  }),
  defineAction({
    name: 'character.mapChain',
    title: 'actions.character.mapChain',
    description: `The chain mapping: which chain of the motion a chain of the character reads (source, a chain name); source null reads none — the chain holds its reference pose; source omitted reads the chain of the same name. ${MAPPING_HINT}`,
    input: z.object({ model: Model, chain: Chain, source: Chain.nullable().optional() }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ model, chain, source }) => mapped(model, await mapChain(model, chain, source)),
  }),
  defineAction({
    name: 'character.listProfiles',
    title: 'actions.character.listProfiles',
    description:
      "The skeleton profiles the project has saved (Data/SkeletonProfiles.json) — AI Desktop Studio's: each skeleton's signature, what it was read from (provider), how many roles, bones left out, reference turns and chains it sets. A profile applies by itself to every file of its skeleton; character.applyProfile lays one on a skeleton of other bones.",
    input: z.object({}),
    risk: 'read',
    unavailable: noProject,
    run: async () => ({
      profiles: [...(await readSavedProfiles()).values()].map(profile => ({
        signature: profile.signature,
        provider: profile.provider ?? null,
        roles: Object.keys(profile.roles).length,
        ignored: profile.ignored?.length ?? 0,
        referencePose: Object.keys(profile.restPose ?? {}).length,
        chains: Object.keys(profile.chains ?? {}).length,
        chainSources: profile.chainSources ?? {},
      })),
    }),
  }),
  defineAction({
    name: 'character.applyProfile',
    title: 'actions.character.applyProfile',
    description: `Reuses a saved profile (character.listProfiles) on one side of a character tab: the roles, bones left out and reference turns of the bones both skeletons name, and its chains and chain mapping. ${MAPPING_HINT}`,
    input: z.object({ model: Model, side: Side, signature: z.string().min(1) }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ model, side, signature }) => {
      await readSavedProfiles()
      return mapped(model, await applyProfile(model, side, signature))
    },
  }),
  defineAction({
    name: 'character.saveProfile',
    title: 'actions.character.saveProfile',
    description:
      "Files the corrections of a model's character tab (mapping, reference poses, chains) in the project's skeleton profiles (Data/SkeletonProfiles.json), by skeleton signature, replacing a saved one of the same skeleton: every motion retargeted onto or from that skeleton uses it from then on — in the tab, in the viewport, in play mode and in the exported game. ⌘S in the tab. Returns the path and the signatures written.",
    input: z.object({ model: Model }),
    risk: 'files',
    unavailable: noProject,
    run: ({ model }) => saveProfiles(model),
  }),
  defineAction({
    name: 'character.save',
    title: 'actions.character.save',
    description:
      "⌘S in a model's character tab: files its skeleton corrections as character.saveProfile does, writes its material changes into the model's source file (each model compiled from it keeping it once as it was: character.restoreSource) and recompiles the model and every other model compiled from that source (materials.compiles: each model with its job, or the error that kept it from compiling, this model first).",
    input: z.object({ model: Model }),
    risk: 'files',
    unavailable: noProject,
    run: async ({ model }) => ({
      ...(profileEdits.isDirty(model) ? { profiles: await saveProfiles(model) } : {}),
      ...(materialEdits.isDirty(model) ? { materials: await saveMaterials(model) } : {}),
    }),
  }),
  defineAction({
    name: 'character.restoreSource',
    title: 'actions.character.restoreSource',
    description:
      "Puts a model's source file back as it was before its first saved edit (an image saved into it, its materials), drops its unsaved material changes, and recompiles it and every other model compiled from that source, which wears it too (compiles: each model with its job, or the error that kept it from compiling, this model first). Works from any of those models, one compiled after the first edit too. What was saved since is lost, with no undo.",
    input: z.object({ model: Model }),
    risk: 'destructive',
    unavailable: noProject,
    run: ({ model }) =>
      withProgress(`${i18n.t('actions.character.restoreSource')} · ${modelNameOf(model)}`, () =>
        inModelSourceTurn(model, async source => {
          const compiles = await rewriteSource(source, model, async models => {
            await restoreOriginal(source, models)
            materialEdits.forget(model)
          })
          return { source, compiles }
        }),
      ),
  }),
  defineAction({
    name: 'character.undo',
    title: 'actions.character.undo',
    description:
      "Undoes the last correction of a model's character tab (mapping, reference pose, chains, or a notify written into a motion file, which is written back); the motion shown follows. ⌘Z in the tab.",
    input: z.object({ model: Model }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ model }) => ({ undone: await stepBack(model, false) }),
  }),
  defineAction({
    name: 'character.redo',
    title: 'actions.character.redo',
    description: "Redoes the last undone correction of a model's character tab. ⇧⌘Z in the tab.",
    input: z.object({ model: Model }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ model }) => ({ redone: await stepBack(model, true) }),
  }),
]

export const CHARACTER_ACTIONS: ActionDef[] = [
  ...MAPPING_ACTIONS,
  defineAction({
    name: 'model.setAnimation',
    title: 'actions.model.setAnimation',
    description: `Sets what a model actor (\`id\`, or several at once with \`ids\`) plays — its Details › Animation: mode asset plays one clip (${CLIP_HELP}) with loop, playing (false holds the pose at start), playRate (${PLAY_RATE.min}-${PLAY_RATE.max}) and start (seconds, the initial position); mode graph plays an animation graph (graph: a .anim.json path). notifies replaces the list of notifies: { clip, at (seconds into it), name } put on the game's bus (game.on(name)) whenever the actor plays that clip. Omitted fields stay as they are; clip or graph null clears it. Plays in the editor's viewport (viewport.setRealtime), in play and in the exported game. One undo step. Returns the actor's animation.`,
    input: z.object({
      id: z.string().optional().describe('The model actor'),
      ids: z
        .array(z.string())
        .min(1)
        .optional()
        .describe('Several model actors given the same settings, one undo step; wins over id'),
      mode: ModelAnimation.shape.mode.optional(),
      clip: z.string().nullable().optional(),
      loop: z.boolean().optional(),
      playing: z.boolean().optional(),
      playRate: z.number().min(PLAY_RATE.min).max(PLAY_RATE.max).optional(),
      start: z.number().min(0).optional(),
      graph: z.string().nullable().optional().describe('Graph mode: the .anim.json it plays'),
      notifies: z.array(Notify).optional(),
    }),
    risk: 'edit',
    unavailable: noLevel,
    run: async ({ id, ids, mode, clip, graph, ...fields }) => {
      const chosen = ids ?? (id ? [id] : [])
      const actors = chosen.map(modelActor)
      const [first] = actors
      if (!first) throw new Error('Give id or ids')
      // A library clip is copied into the project once, whichever actor asked for it.
      const stored = typeof clip === 'string' ? ((await storedClip(first.id, clip)) ?? clip) : clip
      const played = actors.map(actor => playedBy(actor, { mode, clip, stored, graph, fields }))
      const changed = editLevel(`animation:${chosen.join(',')}`, level =>
        played.reduce((edited, actor) => replaceActor(edited, actor), level),
      )
      const read = (one: string) => {
        const after = actorById(changed, one)
        return after?.kind === 'model'
          ? { animation: after.animation, animator: after.animator }
          : null
      }
      return chosen.length === 1
        ? read(chosen[0] ?? '')
        : Object.fromEntries(chosen.map(one => [one, read(one)]))
    },
  }),
  defineAction({
    name: 'model.listClips',
    title: 'actions.model.listClips',
    description:
      "What a model actor can play: the clips its own file carries (name, seconds; known once the viewport has loaded it), the project's motion files (Animations/*.glb, retargeted onto it) and the editor's animation library (AI Desktop Studio's, retargeted too), with what it plays now.",
    input: z.object({ id: z.string().describe('The model actor') }),
    risk: 'read',
    unavailable: noLevel,
    run: async ({ id }) => {
      const actor = modelActor(id)
      return {
        own: ownClipsOf(id),
        project: await projectMotions(),
        library: await libraryNames(),
        mode: animationModeOf(actor),
        animation: actor.animation ?? null,
        graph: actor.animator?.graph ?? null,
      }
    },
  }),
  defineAction({
    name: 'animation.library',
    title: 'actions.animation.library',
    description:
      "The clips of the editor's animation library — AI Desktop Studio's (Idle, Walk, Jump, TurnLeft…), humanoid motions any skinned humanoid plays once retargeted — by name.",
    input: z.object({}),
    risk: 'read',
    run: async () => ({ library: await libraryNames() }),
  }),
  defineAction({
    name: 'animation.importLibraryClip',
    title: 'actions.animation.importLibraryClip',
    description:
      "Copies a clip of the editor's animation library into the project as a motion file (<folder or the animations role's folder>/<name>.glb, glTF), so the exported game carries it; a copy already there is kept. Returns its path, which a model actor's clip or a graph state's asset source may name.",
    input: z.object({
      name: z.string().describe('A library clip, as animation.library lists it'),
      folder: z.string().optional(),
    }),
    risk: 'files',
    unavailable: noProject,
    run: async ({ name, folder }) => ({ path: await importLibraryClip(name, folder) }),
  }),
  defineAction({
    name: 'character.open',
    title: 'actions.character.open',
    description:
      "Opens a compiled model in the character tab — AI Desktop Studio's character workshop: the model alone on a floor, its motions (its own clips, the editor's library, the project's motion files, another model's clips) looked at retargeted onto its skeleton (character.preview), then saved as motion files (character.saveMotion, character.retarget).",
    input: z.object({ model: Model }),
    risk: 'read',
    unavailable: noProject,
    run: ({ model }) => {
      openDocument('character', model)
      return { model }
    },
  }),
  defineAction({
    name: 'character.setMaterial',
    title: 'actions.character.setMaterial',
    description:
      "Changes a material of a compiled model, live in its character tab: one undo step (character.undo), unsaved until character.save writes it into the model's source file and recompiles. Name it by its id or its name (character.modelInfo). Refused when its source does not know it: no glTF source, or a name said twice.",
    input: z.object({
      model: Model,
      material: z.string().min(1),
      color: Color.optional(),
      opacity: Unit.optional().describe('Read only by a blend material'),
      metalness: Unit.optional(),
      roughness: Unit.optional(),
      emissive: Color.optional(),
      alphaMode: AlphaMode.optional(),
      alphaCutoff: Unit.optional().describe('Read only by a mask material'),
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ model, material, ...patch }) => {
      // Taken before the awaits, which leave it (`inEditGesture`): a scrub stays one undo step.
      const gesture = currentEditGesture()
      if (Object.keys(patch).length === 0) throw new Error('Give at least one value to change')
      if (!materialEdits.knows(model)) await modelInfoOf(model)
      const id = materialEdits.idOf(model, material)
      inEditGesture(gesture, () => materialEdits.change(model, id, patch))
      return { model, material: id, changed: Object.keys(patch) }
    },
  }),
  defineAction({
    name: 'character.openAnimation',
    title: 'actions.character.openAnimation',
    description:
      'Opens the Animation window on a compiled model: the motions it can play, the character playing the one chosen, its transport and notifies, and how a motion made for another skeleton is adapted. Refused for a model with no skeleton and no clip: it has nothing to play.',
    input: z.object({ model: Model }),
    risk: 'read',
    unavailable: noProject,
    run: async ({ model }) => {
      const preview = await characterPreviewFor(model)
      const rigged = (await preview.bones()) > 0
      if (animationWaitsOn({ rigged, ownClips: preview.ownClips(), worldFailed: false }))
        throw new Error(`${model} has no skeleton and no clip: it has nothing to play`)
      // Its transport leaves with it: nothing would stop a motion left playing in the tab.
      showCharacterAnimation(model, () => letGo(model))
      return { model }
    },
  }),
  defineAction({
    name: 'character.modelInfo',
    title: 'actions.character.modelInfo',
    description:
      'Reads what a compiled model is made of, in its character tab (opened if need be): triangles, vertices, draws, the memory its images take, its materials with the maps each one uses, and its textures with their size. Names and maps come from its source file when it is a readable glTF; a source of another kind gives the numbers alone.',
    input: z.object({ model: Model }),
    risk: 'read',
    unavailable: noProject,
    run: async ({ model }) => {
      const { images, ...info } = await modelInfoOf(model)
      return {
        ...info,
        // As loaded, each with what it shows now: an agent reads back what it just set.
        materials: info.materials.map(one => ({
          ...one,
          current: materialEdits.now(model, one.id),
        })),
        images: images.map(({ source, slots, width, height }) => ({
          name: source?.name ?? null,
          slots,
          width,
          height,
        })),
      }
    },
  }),
  defineAction({
    name: 'character.preview',
    title: 'actions.character.preview',
    description:
      "Shows a motion on a model in its character tab (opened if need be), retargeted onto its skeleton by the tab's settings (character.retune), playing from its start. Returns its length in seconds and how it fits: the humanoid joints the character has and the motion does not (they stay at rest) and those the motion moves and the character lacks (dropped), fingers left out. Without source, nothing is shown: the character stands at rest.",
    input: z.object({ model: Model, source: MotionSourceInput.optional() }),
    risk: 'read',
    unavailable: noProject,
    run: async ({ model, source }) => {
      if (!source) return letGo(model)
      const shown = await lookAt(model, motionSourceOf(source))
      return shown ? { duration: shown.duration, fit: shown.fit } : null
    },
  }),
  defineAction({
    name: 'character.transport',
    title: 'actions.character.transport',
    description:
      "Plays, stops or places the motion shown in a model's character tab: play true or false, at a time in seconds. Returns where it stands.",
    input: z.object({
      model: Model,
      play: z.boolean().optional(),
      at: z.number().min(0).optional(),
    }),
    risk: 'read',
    unavailable: noProject,
    run: async ({ model, play, at }) => {
      const preview = await characterPreviewFor(model)
      if (play === true) preview.play(at)
      else if (at !== undefined) preview.seek(at)
      else if (play === false) preview.pause()
      return preview.state()
    },
  }),
  defineAction({
    name: 'character.retune',
    title: 'actions.character.retune',
    description:
      "Sets how a model's character tab retargets the motion it shows, and the name it is saved under — AI Desktop Studio's retarget settings: rootMotion, scale. The motion shown is shown again through them.",
    input: z.object({ model: Model, ...Settings, name: z.string().optional() }),
    risk: 'read',
    unavailable: noProject,
    run: async ({ model, rootMotion, scale, name }) => {
      if (name !== undefined) nameMotion(model, name)
      if (rootMotion !== undefined || scale !== undefined)
        await retune(model, { rootMotion, scale })
      const view = characterViewOf(model)
      return { settings: view.settings, name: view.label }
    },
  }),
  defineAction({
    name: 'character.saveMotion',
    title: 'actions.character.saveMotion',
    description:
      "Writes the motion a model's character tab shows, as it plays it, to a motion file of the project (<folder or the animations role's folder>/<name>.glb, glTF: the character's skeleton at rest and the clip) — AI Desktop Studio's « Enregistrer le mouvement ». It plays as it is on this model and is retargeted onto any other; a model actor plays it by its path. A file of that name is kept: the new one takes the next free name (<name>-2…). Returns its path.",
    input: z.object({
      model: Model,
      name: z.string().optional().describe("The file's name; the tab's by default"),
      folder: z.string().optional(),
    }),
    risk: 'files',
    unavailable: noProject,
    run: ({ model, name, folder }) => saveShown(model, name, folder),
  }),
  defineAction({
    name: 'character.retarget',
    title: 'actions.character.retarget',
    description:
      "Retargets several motions onto a compiled model at once and writes each to a motion file of the project, as a batch: sources are library clips, project motion files or another model's clips; each is written to <folder>/<name>.glb (name: <Model>_<clip> by default). rootMotion and scale as character.retune. Opens the model's character tab to read its skeleton. Returns each path, its length and how it fit.",
    input: z.object({
      model: Model,
      sources: z
        .array(z.object({ source: MotionSourceInput, name: z.string().optional() }))
        .min(1)
        .max(50),
      ...Settings,
      folder: z.string().optional(),
    }),
    risk: 'files',
    unavailable: noProject,
    run: ({ model, sources, rootMotion, scale, folder }) =>
      retargetMany(
        model,
        sources.map(one => ({ source: motionSourceOf(one.source), name: one.name })),
        { rootMotion: rootMotion ?? 'inPlace', ...(scale ? { scale } : {}) },
        folder,
      ),
  }),
  defineAction({
    name: 'character.importMotion',
    title: 'actions.character.importMotion',
    description:
      "Copies a motion file's bytes (a .glb, or a .gltf holding its buffer, with an animation of its joints) into the project as <folder or the animations role's folder>/<name>.glb — AI Desktop Studio's import. Refuses a file with no animation. Returns its path.",
    input: z.object({
      name: z.string().min(1),
      bytes: z.array(z.number().int().min(0).max(255)).min(12),
      folder: z.string().optional(),
    }),
    risk: 'files',
    unavailable: noProject,
    run: async ({ name, bytes, folder }) => {
      const data = Uint8Array.from(bytes)
      readMotion(data)
      return { path: await writeNewMotion(name, folder, data) }
    },
  }),
  defineAction({
    name: 'viewport.setRealtime',
    title: 'actions.viewport.setRealtime',
    description:
      "The viewport's Realtime animations: on, the level viewport plays the model actors' animations live while editing; off (the default), each holds its pose. Play mode always plays them. Kept for this visit. Returns the state.",
    input: z.object({ on: z.boolean() }),
    risk: 'read',
    run: ({ on }) => {
      useEditorStore.setState({ realtime: on })
      return { realtime: on }
    },
  }),
]
