import { z } from 'zod'
import { defined } from '@shared/guards'
import { sameValues } from '@/helpers/objects'
import { mergedInto } from './engineFields'
import {
  CharacterFields,
  DEFAULT_PLAYER_MODE,
  LevelSettings,
  nullableFields,
  OnFootMode,
  type PlayerMode,
} from './level'
import { withoutEmptyCharacter } from './edits'
import { LEGACY_MOVES, upgradedPlayer } from './levelUpgrade'
import { isPawnPath } from './pawn'

/** The player a project plays every scene with: its pawn, its mode on foot, the engine's character
 *  fields it sets, how fast its body turns. */
const ProjectPlayer = z.object({
  pawn: z
    .string()
    .optional()
    .describe(
      'The pawn every scene plays unless it names its own: a pawn file (Pawns/<Name>.pawn.json), spawned at the Player Start the scene begins at',
    ),
  mode: OnFootMode.optional(),
  character: CharacterFields.optional(),
  turnSpeed: LevelSettings.shape.player.shape.turnSpeed,
})

/**
 * The Game mode panel's project part: the game mode every scene plays with, unless it holds its own —
 * the player's mode, character and turn, the interfaces over the game, the player's keys. A scene
 * keeps in its own settings only what differs; the game reads both through `gameModeOf`. A
 * vehicle or an aircraft drives an actor of one scene, so it is never the project's.
 */
export const GameMode = z.object({
  // A project written before the character's fields holds its moves by name (`levelUpgrade.ts`).
  player: z.preprocess(upgradedPlayer, ProjectPlayer).optional(),
  /** The interfaces (`.ui.json` project paths) shown over the game from its start, bottom first. */
  gui: z.array(z.string()).optional(),
  /** The player's control map (a `.input.json` project path); absent: the built-in keys. */
  controls: z.string().optional(),
})
export type GameMode = z.infer<typeof GameMode>

/** The fields of the game mode a scene may hold its own of; `character` field by field. */
export const GameModeField = z.enum(['pawn', 'mode', 'character', 'turnSpeed', 'gui', 'controls'])
export type GameModeField = z.infer<typeof GameModeField>

/** The fields a scene written before game modes always held, which a project now gives. */
export const LIFTED_FIELDS = GameModeField.extract(['pawn', 'mode', 'character', 'gui']).options

/** The player a scene plays: its own settings, its project's game mode where it holds none. */
export type PlayedPlayer = LevelSettings['player'] & {
  mode: PlayerMode
  character: CharacterFields
}

export type PlayedGameMode = {
  player: PlayedPlayer
  gui: readonly string[]
  /** Null: the built-in keys. */
  controls: string | null
}

/** No character field of its own: one object, so a form fed it keeps its drawing. */
export const NO_CHARACTER: CharacterFields = Object.freeze({})

/** The project's value of each field; where it says nothing, first person at the engine's own. */
export function projectGameMode(game: GameMode | undefined): PlayedGameMode {
  return {
    player: {
      ...game?.player,
      mode: game?.player?.mode ?? DEFAULT_PLAYER_MODE,
      character: game?.player?.character ?? NO_CHARACTER,
    },
    gui: game?.gui ?? [],
    controls: game?.controls ?? null,
  }
}

/** What a scene plays with: each field its own, else its project's, else the default. */
export function gameModeOf(game: GameMode | undefined, settings: LevelSettings): PlayedGameMode {
  const inherited = projectGameMode(game)
  return {
    player: {
      ...inherited.player,
      ...defined(settings.player),
      // The character field by field: the scene's own over its project's.
      character: { ...inherited.player.character, ...settings.player.character },
    },
    gui: settings.gui ?? inherited.gui,
    controls: settings.controls === undefined ? inherited.controls : settings.controls,
  }
}

/** The game mode's fields under the player, the interfaces and the keys aside. */
export type PlayerField = Exclude<GameModeField, 'gui' | 'controls'>

/** What a game mode's fields live in: a project's game mode, a scene's settings, what it plays. */
type Holder = { player?: { [F in PlayerField]?: unknown }; gui?: unknown; controls?: unknown }

/** Where each field lives: the interfaces and the keys at the top, the rest under the player. */
const atTop = (field: GameModeField): field is 'gui' | 'controls' =>
  field === 'gui' || field === 'controls'

/** `field` as `holder` has it. */
export const valueIn = (holder: Holder, field: GameModeField): unknown =>
  atTop(field) ? holder[field] : holder.player?.[field]

/** Whether `holder` — a scene's settings, a project's game mode — holds a value of `field`. */
export const holds = (holder: Holder, field: GameModeField): boolean =>
  valueIn(holder, field) !== undefined

/** The `project.update` game patch putting `field` back to its default. */
export function gameModeReset(field: GameModeField): GameModePatch {
  if (field === 'gui') return { gui: null }
  if (field === 'controls') return { controls: null }
  return { player: { [field]: null } }
}

/** The scene's settings giving `fields` back to its project. */
export function inheriting(
  settings: LevelSettings,
  fields: readonly GameModeField[],
): LevelSettings {
  const player = { ...settings.player }
  const next: LevelSettings = { ...settings, player }
  for (const field of fields) {
    if (atTop(field)) delete next[field]
    else delete player[field]
  }
  return next
}

/**
 * The game mode a project takes from its start scene, as written before game modes (no mode was
 * first person, no interface none): that scene's mode on foot, moves and interfaces. A start
 * scene driving a vehicle or an aircraft gives its moves only: the project stays on foot. Its
 * body and its look stay its own.
 */
export function gameModeFrom(settings: LevelSettings): GameMode {
  const { player, gui } = gameModeOf(undefined, settings)
  const onFoot = OnFootMode.safeParse(player.mode)
  // Only what differs from what a project saying nothing plays: the rest stays the default's.
  const moves = Object.fromEntries(
    Object.entries(LEGACY_MOVES).flatMap(([field, legacy]) => {
      const own = player.character[field]
      return own === undefined || own === legacy ? [] : [[field, own]]
    }),
  )
  const own = defined({
    // A pawn file is the game's; an actor driven is the scene's own.
    pawn: isPawnPath(player.pawn) ? player.pawn : undefined,
    mode: onFoot.success && onFoot.data !== DEFAULT_PLAYER_MODE ? onFoot.data : undefined,
    character: Object.keys(moves).length > 0 ? moves : undefined,
  })
  return {
    ...(Object.keys(own).length > 0 && { player: own }),
    ...(gui.length > 0 && { gui: [...gui] }),
  }
}

/**
 * A scene laid by a template (written as this version reads a scene), read against its project:
 * the values it holds that the project already plays are given back, so it follows the project
 * there — the character field by field —; what it leaves out it takes from the project already.
 */
export function withoutSame(settings: LevelSettings, game: GameMode | undefined): LevelSettings {
  const inherited = projectGameMode(game)
  const same = (field: GameModeField) =>
    sameValues(valueIn(settings, field), valueIn(inherited, field))
  const next = inheriting(
    settings,
    GameModeField.options.filter(
      field => field !== 'character' && holds(settings, field) && same(field),
    ),
  )
  const own = settings.player.character
  if (!own) return next
  // A project that sets none of the old moves plays the engine's, which they were.
  const played = (field: string) => inherited.player.character[field] ?? LEGACY_MOVES[field]
  const kept = Object.fromEntries(
    Object.entries(own).filter(([field, value]) => !sameValues(value, played(field))),
  )
  return { ...next, player: withoutEmptyCharacter({ ...next.player, character: kept }) }
}

/** A change of the project's game mode, as `project.update` takes it: null puts a field back, a
 *  character field given null the engine's default again. */
export const GameModePatch = nullableFields({
  ...GameMode.shape,
  // Read as `GameMode.player` is: a patch naming the moves by their old names too.
  player: z.preprocess(upgradedPlayer, nullableFields(ProjectPlayer.shape)).optional(),
})
export type GameModePatch = z.infer<typeof GameModePatch>

/** The project's game mode with `patch` over it: a field given null is the default again. */
export function patchedGameMode(game: GameMode | undefined, patch: GameModePatch): GameMode {
  const next = GameMode.parse(mergedInto(game ?? {}, patch))
  return next.player ? { ...next, player: withoutEmptyCharacter(next.player) } : next
}
