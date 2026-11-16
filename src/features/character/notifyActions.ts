import { z } from 'zod'
import { defineAction, ofModule, type ActionDef } from '@/core/actions/registry'
import { noProject } from '@/stores/project'
import { characterViewOf } from './characterDocs'
import { ModelFile } from './motionSource'
import {
  addNotify,
  editNotify,
  readClipNotifies,
  removeNotifies,
  type NotifyTarget,
} from './motionNotifies'

/**
 * Notifies as actions: events at a time of a clip, saved in the motion file itself
 * (glTF `extras`, under the studio's key), heard by scripts through `game.on(name)` whenever a
 * character plays the clip — one clip of the model or a graph's, a sequence's section, a script's
 * `self.anim.play`. Each edit is one step of the history of the model's Animation mode.
 */

const Model = ModelFile.describe(
  "The model whose Animation mode's history takes the step (and whose shown motion is the default file), by its glTF file",
)

const Where = {
  model: Model,
  file: z
    .string()
    .optional()
    .describe(
      "A motion file of the project (Animations/Run.glb). Default: the one the model's Animation mode shows",
    ),
  clip: z.number().int().min(0).default(0).describe('Which clip of the file, from 0'),
}

/** The file asked for, or the project motion the model's Animation mode shows; refused otherwise. */
function targetOf(input: { model: string; file?: string; clip: number }): NotifyTarget {
  if (input.file) return { model: input.model, file: input.file, clip: input.clip }
  const source = characterViewOf(input.model).source
  if (source?.kind !== 'file')
    throw new Error(
      "Notifies are saved in a motion file of the project: pass file, or show one in the model's Animation mode (character.preview with file; a library or own clip is saved first with character.saveMotion)",
    )
  return { model: input.model, file: source.path, clip: input.clip }
}

const answer = async (target: NotifyTarget) => {
  const clips = await readClipNotifies(target.file)
  const held = clips[target.clip]
  return {
    file: target.file,
    clip: target.clip,
    duration: held?.duration ?? 0,
    notifies: held?.notifies ?? [],
  }
}

/** A motion's notifies: the animation's, refused while the project switches it off. */
export const NOTIFY_ACTIONS: ActionDef[] = ofModule('animation', [
  defineAction({
    name: 'character.listNotifies',
    title: 'actions.character.listNotifies',
    description:
      "Lists the notifies of a motion file's clip — the notifies of an animation sequence: { id, name, time (seconds) }, with the clip's length. Scripts hear each as game.on(name) whenever a character plays the clip.",
    input: z.object(Where),
    risk: 'read',
    unavailable: noProject,
    run: input => answer(targetOf(input)),
  }),
  defineAction({
    name: 'character.addNotify',
    title: 'actions.character.addNotify',
    description:
      "Adds a notify to a motion file's clip at time seconds (held inside the clip), named name. It is written into the file (glTF extras), so every character playing the clip puts it on the game's bus: scripts hear game.on(name, { actor, clip }) and AnimationEvent. One undoable step of the history of the model's Animation mode. Returns its id and the clip's notifies.",
    input: z.object({
      ...Where,
      time: z.number().min(0).describe('Seconds into the clip'),
      name: z.string().min(1).default('Notify').describe('What scripts hear: game.on(name)'),
    }),
    risk: 'files',
    unavailable: noProject,
    run: async ({ time, name, ...input }) => {
      const target = targetOf(input)
      const id = await addNotify(target, time, name)
      return { id, ...(await answer(target)) }
    },
  }),
  defineAction({
    name: 'character.editNotify',
    title: 'actions.character.editNotify',
    description:
      "Moves (time, seconds) or renames (name) a notify of a motion file's clip, written into the file. One undoable step of the history of the model's Animation mode.",
    input: z.object({
      ...Where,
      id: z.string().min(1),
      time: z.number().min(0).optional(),
      name: z.string().min(1).optional(),
    }),
    risk: 'files',
    unavailable: noProject,
    run: async ({ id, time, name, ...input }) => {
      const target = targetOf(input)
      await editNotify(target, id, { time, name })
      return answer(target)
    },
  }),
  defineAction({
    name: 'character.removeNotify',
    title: 'actions.character.removeNotify',
    description:
      "Takes notifies off a motion file's clip, written into the file. One undoable step of the history of the model's Animation mode.",
    input: z.object({ ...Where, ids: z.array(z.string().min(1)).min(1) }),
    risk: 'files',
    unavailable: noProject,
    run: async ({ ids, ...input }) => {
      const target = targetOf(input)
      await removeNotifies(target, ids)
      return answer(target)
    },
  }),
])
