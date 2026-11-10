import { z } from 'zod'
import { defined } from '@shared/guards'
import { sameValues } from '@/helpers/objects'
import { mergedInto } from './engineFields'
import {
  LevelSettings,
  nullableFields,
  OnFootMode,
  PLAYER_DEFAULTS,
  type PlayerMode,
} from './level'

/** The player's moves, bounded as a scene's own are. */
const PlayerMoves = LevelSettings.shape.player.pick({
  walkSpeed: true,
  jumpSpeed: true,
  jumps: true,
})

/**
 * The Game mode panel's project part: the game mode every scene plays with, unless it holds its own —
 * the player's mode and moves, the interfaces over the game, the player's keys. A scene keeps in
 * its own settings only what differs; the game reads both through `gameModeOf`. A vehicle or an
 * aircraft drives an actor of one scene, so it is never the project's.
 */
export const GameMode = z.object({
  player: PlayerMoves.extend({ mode: OnFootMode.optional() }).optional(),
  /** The interfaces (`.ui.json` project paths) shown over the game from its start, bottom first. */
  gui: z.array(z.string()).optional(),
  /** The player's control map (a `.input.json` project path); absent: the built-in keys. */
  controls: z.string().optional(),
})
export type GameMode = z.infer<typeof GameMode>

type ProjectPlayer = Required<NonNullable<GameMode['player']>>

/** The fields of the game mode a scene may hold its own of. */
export const GameModeField = z.enum(['mode', 'walkSpeed', 'jumpSpeed', 'jumps', 'gui', 'controls'])
export type GameModeField = z.infer<typeof GameModeField>

/** The fields a scene written before game modes always held, which a project now gives. */
export const LIFTED_FIELDS = GameModeField.extract([
  'mode',
  'walkSpeed',
  'jumpSpeed',
  'jumps',
  'gui',
]).options

/** The player a scene plays: its own settings, its project's game mode where it holds none. */
export type PlayedPlayer = LevelSettings['player'] & {
  mode: PlayerMode
  walkSpeed: number
  jumpSpeed: number
  jumps: number
}

export type PlayedGameMode = {
  player: PlayedPlayer
  gui: readonly string[]
  /** Null: the built-in keys. */
  controls: string | null
}

/**
 * The project's value of each field; where it says nothing, what every scene played before game
 * modes (`PLAYER_DEFAULTS`).
 */
export function projectGameMode(
  game: GameMode | undefined,
): Omit<PlayedGameMode, 'player'> & { player: ProjectPlayer } {
  return {
    player: { ...PLAYER_DEFAULTS, ...game?.player },
    gui: game?.gui ?? [],
    controls: game?.controls ?? null,
  }
}

/** What a scene plays with: each field its own, else its project's, else the default. */
export function gameModeOf(game: GameMode | undefined, settings: LevelSettings): PlayedGameMode {
  const inherited = projectGameMode(game)
  return {
    player: { ...inherited.player, ...defined(settings.player) },
    gui: settings.gui ?? inherited.gui,
    controls: settings.controls === undefined ? inherited.controls : settings.controls,
  }
}

type PlayerField = Exclude<GameModeField, 'gui' | 'controls'>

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
 * scene driving a vehicle or an aircraft gives its moves only: the project stays on foot.
 */
export function gameModeFrom(settings: LevelSettings): GameMode {
  const { player, gui } = gameModeOf(undefined, settings)
  const onFoot = OnFootMode.safeParse(player.mode)
  // Only what differs from what a project saying nothing plays: the rest stays the default's.
  const own = defined({
    mode: onFoot.success && onFoot.data !== PLAYER_DEFAULTS.mode ? onFoot.data : undefined,
    walkSpeed: player.walkSpeed === PLAYER_DEFAULTS.walkSpeed ? undefined : player.walkSpeed,
    jumpSpeed: player.jumpSpeed === PLAYER_DEFAULTS.jumpSpeed ? undefined : player.jumpSpeed,
    jumps: player.jumps === PLAYER_DEFAULTS.jumps ? undefined : player.jumps,
  })
  return {
    ...(Object.keys(own).length > 0 && { player: own }),
    ...(gui.length > 0 && { gui: [...gui] }),
  }
}

/**
 * A scene laid by a template (written as this version reads a scene), read against its project:
 * the values it holds that the project already plays are given back, so it follows the project
 * there; what it leaves out it takes from the project already.
 */
export function withoutSame(settings: LevelSettings, game: GameMode | undefined): LevelSettings {
  const inherited = projectGameMode(game)
  const same = (field: GameModeField) =>
    sameValues(valueIn(settings, field), valueIn(inherited, field))
  return inheriting(
    settings,
    GameModeField.options.filter(field => holds(settings, field) && same(field)),
  )
}

/** A change of the project's game mode, as `project.update` takes it: null puts a field back. */
export const GameModePatch = nullableFields({
  ...GameMode.shape,
  player: nullableFields(GameMode.shape.player.unwrap().shape).optional(),
})
export type GameModePatch = z.infer<typeof GameModePatch>

/** The project's game mode with `patch` over it: a field given null is the default again. */
export const patchedGameMode = (game: GameMode | undefined, patch: GameModePatch): GameMode =>
  GameMode.parse(mergedInto(game ?? {}, patch))
