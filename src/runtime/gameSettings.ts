import type { WorldOptions } from 'trillion3d'
import { CREATION_PHYSICS, mergedSettings, worldOptionsOf } from '@/engine/engineSettings'
import { sameValues } from '@/helpers/objects'
import { gameModeOf, type PlayedPlayer } from '@/model/gameMode'
import type { EngineSettings, Level, LevelSettings } from '@/model/level'
import type { Project } from '@/model/project'
import type { ProjectAudio } from '@/model/sound'

/**
 * Everything a game applies of its project and its first level, read in one place for play mode
 * and the exported player alike: Project Settings › Engine (every family by field, the quality,
 * the physics) under the level's own, and Project Settings › Audio. The rest of the level (sky,
 * post, player, interfaces) travels with the level itself (`session.ts`).
 */
type GameSettings = {
  /** What `createWorld` takes. */
  world: WorldOptions
  /** Project Settings › Engine under the level's own: what the world is made with. */
  engine: EngineSettings
  /** The sound classes, for every run of the game. */
  audio: ProjectAudio | undefined
}

export function gameSettings(project: Project, level: Level): GameSettings {
  const engine = mergedSettings(project, level)
  const atCreation = Object.fromEntries(
    Object.entries(engine.physics ?? {}).filter(([key]) => CREATION_PHYSICS.has(key)),
  )
  return {
    engine,
    world: {
      ...worldOptionsOf(engine),
      controls: 'none',
      // The level's World Settings alone: one stored in the engine physics before
      // `engine.setPhysicsWorld` refused it is left out.
      physics: { ...atCreation, gravity: { x: 0, y: -level.settings.gravity, z: 0 } },
    },
    audio: project.audio,
  }
}

/**
 * The physics options read at the world's creation that `to` sets otherwise than `made`, what
 * the world was made with: a scene changed to cannot have them (`game.ts` says so).
 */
export const creationPhysicsChanged = (
  made: EngineSettings['physics'],
  to: EngineSettings['physics'],
): string[] => [...CREATION_PHYSICS].filter(key => !sameValues(made?.[key], to?.[key]))

/**
 * A level as the game plays it: its player's mode, moves and jumps, its interfaces and its keys
 * settled against its project's game mode (`gameModeOf`), so nothing it runs falls back on a
 * default the project overrides.
 */
export type PlayedLevel = Level & {
  settings: LevelSettings & { player: PlayedPlayer; gui: string[]; controls: string | null }
}

export function playedLevel(project: Project, level: Level): PlayedLevel {
  const { player, gui, controls } = gameModeOf(project.game, level.settings)
  return { ...level, settings: { ...level.settings, player, gui: [...gui], controls } }
}
