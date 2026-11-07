import type { InputMapModule } from '@shared/domain/inputMap'
import { defaultActiveContexts, inputOverwrites, orderedMaps } from '@/runtime/inputActions'
import {
  withDefaultInputMaps,
  withoutDuplicateInputMapIds,
  type InputMap,
} from '@/runtime/inputMap'

/** A map as a problem names it: the file declaring it, none for a built-in context. */
type InputMapSide = { id: string; priority: number; path: string | null }

export type InputMapProblem =
  /** Two files carry one context id — ADS's `game.inputMap.duplicateId`, on the later file. */
  | { kind: 'duplicateId'; id: string; path: string }
  /** Two maps in service from the start declare one action, and the game keeps `winner`'s. */
  | { kind: 'overwrite'; action: string; loser: InputMapSide; winner: InputMapSide }

/**
 * What the project's control maps will do to each other once a game starts, read before one does:
 * the maps the game folds — the project's, completed by the built-in contexts it leaves out — put
 * through the runtime's own rule (`inputOverwrites`), so the panel says what Play would.
 */
export function inputMapProblems(modules: readonly InputMapModule[]): InputMapProblem[] {
  const ids = [...new Set(modules.map(one => one.map.id))]
  const duplicates = ids.flatMap((id): InputMapProblem[] => {
    const later = modules.filter(one => one.map.id === id)[1]
    return later ? [{ kind: 'duplicateId', id, path: later.path }] : []
  })

  // The maps the game is handed, the later file of an id left out as it leaves it out. Then
  // `withDefaultInputMaps` hands them back first and in their order, the built-in contexts after
  // them: a map's index says which file, if any, it came from.
  const played = withoutDuplicateInputMapIds(modules)
  const folded = withDefaultInputMaps(played.map(one => one.map))
  const paths = new Map(folded.map((map, at) => [map, played[at]?.path ?? null]))
  const side = (map: InputMap): InputMapSide => ({
    id: map.id,
    priority: map.priority,
    path: paths.get(map) ?? null,
  })
  const overwrites = inputOverwrites(orderedMaps(folded, defaultActiveContexts(folded))).map(
    ({ action, overwritten, by }): InputMapProblem => ({
      kind: 'overwrite',
      action,
      loser: side(overwritten),
      winner: side(by),
    }),
  )

  return [...duplicates, ...overwrites]
}
