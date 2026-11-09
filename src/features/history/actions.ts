import { z } from 'zod'
import { defineAction, type ActionDef } from '@/core/actions/registry'
import { HISTORY_LIMIT } from '@/core/history'
import { reached } from '@/core/historySteps'
import { revealPanel } from '@/features/shell/panels'
import { actorById } from '@/model/hierarchy'
import { stoppedWords } from '@/stores/canvases'
import { noProject } from '@/stores/project'
import { useLevelStore } from '@/stores/level'
import { historySource, nameAllSteps, type HistorySource } from './historySources'
import { historySteps } from './historyLabels'

// From the first edit on, whether or not the panel was ever opened: a step pushed unnamed stays so.
nameAllSteps()

const Path = z
  .string()
  .optional()
  .describe(
    'The scene file or an open document (material, interface, particle system, sequence, control map, animation graph); absent: the document in front, the scene for any other tab',
  )

/** The steps as an agent reads them: in English, by action name, the scene's actors by name. */
function stepsRead({ kind, path, history, titles }: HistorySource) {
  const level = useLevelStore.getState().level
  return {
    kind,
    path,
    applied: history.past.length,
    limit: HISTORY_LIMIT,
    // Older steps fell off: undoing everything listed is not the file as it was opened.
    trimmed: history.dropped !== null,
    steps: historySteps(history, titles).map(step => ({
      step: step.applied,
      action: step.action ?? step.operation,
      actors: step.actors.map(id => (level && actorById(level, id)?.name) ?? id),
      applied: step.done,
      at: step.at === null ? null : new Date(step.at).toISOString(),
    })),
  }
}

/** The Undo History: what each step was, and a jump to any of them, in any document. */
export const HISTORY_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'history.list',
    title: 'actions.history.list',
    description:
      "Lists the undo steps of the scene or of an open document, oldest first, as the Undo History panel lists them: for each, `step` (how many steps are applied once it is), the `action` that made it (or, for one no action ran, the edit its command names, as the panel titles it: a viewport drag `move`, a picture's stroke `pixels`, a caption typed `layer:text`, a layer drawn on the canvas `layer:add`; `replace` for a document edit made outside any action), the scene's actors it named, whether it is applied (false: undone, redo brings it back) and when. `applied` is how many are applied now; `trimmed` says older steps fell off the limit. Changes nothing.",
    input: z.object({ path: Path }),
    risk: 'read',
    unavailable: noProject,
    run: ({ path }) => stepsRead(historySource(path)),
  }),
  defineAction({
    name: 'history.undoTo',
    title: 'actions.history.undoTo',
    description:
      "Jumps the undo history of the scene or of an open document to a step, as a click in the Undo History panel: undoes or redoes every step in between, in one go. `step` is a `step` of history.list (0: before the first one listed). Undone steps stay redoable until the next edit. Returns history.list's answer — with `stopped` when a step on the way could not be undone or redone (a picture's step whose kept pixels are gone): the jump stops there (`applied` says where), and that step leaves the list with the ones it put out of reach.",
    input: z.object({
      path: Path,
      step: z.number().int().min(0).describe('How many steps stay applied (history.list › step)'),
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, step }, source) => {
      const held = historySource(path)
      await held.handsOff?.()
      held.jump(step)
      if (source !== 'ui') revealPanel('history')
      const now = historySource(held.path ?? undefined)
      const read = stepsRead(now)
      if (reached(held.history, now.history, step)) return read
      return { ...read, stopped: stoppedWords(now.path ?? now.kind, 'en') }
    },
  }),
  defineAction({
    name: 'history.clear',
    title: 'actions.history.clear',
    description:
      "Discards the undo history of the scene or of an open document, as the panel's « Discard History »: it stays as it is, unsaved changes included, but nothing before now can be undone or redone. Cannot itself be undone.",
    input: z.object({ path: Path }),
    risk: 'edit',
    unavailable: noProject,
    run: ({ path }) => {
      const held = historySource(path)
      held.clear()
      return stepsRead(historySource(held.path ?? undefined))
    },
  }),
]
