import type { PlayerMode } from '@/model/level'
import { defaultActiveContexts, inputOverwrites, orderedMaps } from '@/runtime/inputActions'
import { playedInputMaps, type ControlMaps, type InputMap } from '@/runtime/inputMap'

/** A map as a problem names it: the file declaring it, none for a built-in context. */
type InputMapSide = { id: string; priority: number; path: string | null }

export type InputMapProblem =
  /** Two files carry one context id — ADS's `game.inputMap.duplicateId`, on the later file. */
  | { kind: 'duplicateId'; id: string; path: string }
  /** Two maps in service from the start declare one action, and the game keeps `winner`'s. */
  | { kind: 'overwrite'; action: string; loser: InputMapSide; winner: InputMapSide }
  /** The game mode names a player map the project does not hold: Play takes the built-in keys. */
  | { kind: 'missingControls'; path: string }

/**
 * What the project's control maps will do to each other once a game starts on the open scene, read
 * before one does: the maps the game folds (`playedInputMaps`) — the project's, the scene's player
 * map over the context it plays (`player`, its game mode's), the built-in contexts they leave out —
 * put through the runtime's own rule (`inputOverwrites`), so the panel says what Play would.
 */
export function inputMapProblems(
  files: ControlMaps,
  player: { controls: string | null; mode: PlayerMode },
): InputMapProblem[] {
  const ids = [...new Set(files.maps.map(one => one.map.id))]
  const duplicates = ids.flatMap((id): InputMapProblem[] => {
    const later = files.maps.filter(one => one.map.id === id)[1]
    return later ? [{ kind: 'duplicateId', id, path: later.path }] : []
  })

  const missing: InputMapProblem[] = []
  const played = playedInputMaps(files, player, path =>
    missing.push({ kind: 'missingControls', path }),
  )
  const folded = played.map(one => one.map)
  const paths = new Map(played.map(one => [one.map, one.path]))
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

  return [...missing, ...duplicates, ...overwrites]
}
