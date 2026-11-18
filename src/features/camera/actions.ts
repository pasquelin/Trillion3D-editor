import { z } from 'zod'
import { defineAction, editContext, type ActionDef } from '@/core/actions/registry'
import { checkValues, loadEngineSchema } from '@/engine/engineSchema'
import { replaceActor } from '@/model/edits'
import { actorById } from '@/model/hierarchy'
import { JsonValue } from '@/model/level'
import { editLevel, noLevel, requireActorOf } from '@/stores/level'
import { withFields } from '@shared/collections'
import { engineFields } from '@shared/legacyNames'

export const CAMERA_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'camera.setPostProcess',
    title: 'actions.camera.setPostProcess',
    description:
      "Sets a camera actor's own post-process (`id`, or several at once with `ids`) — its Details › Post-process, as a camera's Post Process Settings: values, the fields of the world's settings a camera may set (engine.schema cameraPostProcess: the exposure, the film grain, the colour fringe, the vignette's shape and tint, the film curve, the white balance and colour grade, the ambient occlusion, the screen reflections, and the vignette and sharpening), each checked against the engine's bounds and set where named, a value null back to the world's; weight 0 to 1, how much of it the view takes over the world's (below 1 the engine blends the numbers it blends and sets the others), null back to 1. It plays while this camera is the view: the game's camera when the game starts from it, a sequence's camera cut, a pane looking through it. One undo step. Returns the camera's post-process and weight.",
    input: z.object({
      id: z.string().optional(),
      ids: z.array(z.string()).optional(),
      values: engineFields(z.record(z.string(), JsonValue)).default({}),
      weight: z.number().min(0).max(1).nullable().optional(),
    }),
    risk: 'edit',
    unavailable: noLevel,
    run: async ({ id, ids, values, weight }) => {
      const chosen = ids ?? (id ? [id] : [])
      if (!chosen.length) throw new Error('Give id or ids')
      const cameras = () => chosen.map(one => requireActorOf(one, 'camera'))
      // Refused before the schema's fetch: an id that names no camera.
      cameras()
      const within = editContext()
      const fields = Object.fromEntries(
        Object.entries((await loadEngineSchema()).cameraPostProcess).map(([name, field]) => [
          name,
          field.property,
        ]),
      )
      checkValues(values, fields, 'camera post-process field')
      // Read again: the schema's fetch may have let another edit land meanwhile.
      const changed = within(() =>
        editLevel(`cameraPost:${chosen.join(',')}`, level =>
          cameras().reduce((edited, camera) => {
            const { postProcess, postProcessWeight, ...rest } = camera
            const post = withFields(postProcess ?? {}, values)
            const kept = weight === undefined ? postProcessWeight : (weight ?? undefined)
            return replaceActor(edited, {
              ...rest,
              ...(Object.keys(post).length ? { postProcess: post } : {}),
              ...(kept === undefined ? {} : { postProcessWeight: kept }),
            })
          }, level),
        ),
      )
      const read = (one: string) => {
        const after = actorById(changed, one)
        return after?.kind === 'camera'
          ? { postProcess: after.postProcess ?? {}, weight: after.postProcessWeight ?? 1 }
          : null
      }
      return chosen.length === 1
        ? read(chosen[0] ?? '')
        : Object.fromEntries(chosen.map(one => [one, read(one)]))
    },
  }),
]
