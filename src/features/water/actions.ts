import { z } from 'zod'
import { defineAction, type ActionDef } from '@/core/actions/registry'
import { patchActors } from '@/model/edits'
import { actorById } from '@/model/hierarchy'
import { WATER_PRESET_NAMES, WATER_PRESETS } from '@/model/water'
import { editLevel, noLevel, requireActor, useLevelStore } from '@/stores/level'
import { withEngineValues } from './drawing'

export const WATER_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'water.applyPreset',
    title: 'actions.water.applyPreset',
    description:
      'Gives Water actors a ready look: stream (clear, ruffled, with a current), lake (clear and calm, a new water\'s), sea (deep blue, large waves), murky (a pond one sees little into). Writes the look, the waves and the current of each water (ids, default the selected ones), and the light patterns and small ripples of the scene, which every water of it shares, one undo step. Their size, place and physics stay. Refine with level.updateActor and engine.setSettings { scope: "level" }.',
    input: z.object({
      ids: z.array(z.string()).min(1).optional(),
      preset: z.enum(WATER_PRESET_NAMES),
    }),
    risk: 'edit',
    unavailable: noLevel,
    module: 'water',
    run: ({ ids, preset }) => {
      const asked = ids ?? useLevelStore.getState().selection
      if (asked.length === 0)
        throw new Error('Give ids, or select a Water: level.find { kind: "water" } lists them.')
      const other = asked.find(id => requireActor(id).kind !== 'water')
      if (other)
        throw new Error(`${other} is not a Water. level.find { kind: "water" } lists them.`)
      const { look, drawing } = WATER_PRESETS[preset]
      const next = editLevel(`water:${asked.join(',')}:${preset}`, level =>
        withEngineValues(
          patchActors(
            level,
            asked.map(id => [id, look]),
          ),
          drawing,
        ),
      )
      return { waters: asked.map(id => actorById(next, id)), engine: drawing }
    },
  }),
]
