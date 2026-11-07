import type { WorldOptions } from 'trillion3d'
import { mergedSettings, worldOptionsFor } from '@/engine/engineSettings'
import type { JsonValue, Level } from '@/model/level'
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
  /** The physics fields the engine reads live, written once the world exists. */
  livePhysics: Record<string, JsonValue>
  /** The sound classes, for every run of the game. */
  audio: ProjectAudio | undefined
}

/** The world physics options the engine reads once, at creation; the others are live fields. */
const CREATION_PHYSICS = new Set(['budget', 'simulationRange', 'step', 'restitutionThreshold'])

export function gameSettings(project: Project, level: Level): GameSettings {
  const physics = Object.entries(mergedSettings(project, level).physics ?? {})
  const atCreation = Object.fromEntries(physics.filter(([key]) => CREATION_PHYSICS.has(key)))
  return {
    world: {
      ...worldOptionsFor(project, level),
      controls: 'none',
      // The level's World Settings alone: one stored in the engine physics before
      // `engine.setPhysicsWorld` refused it is left out.
      physics: { ...atCreation, gravity: { x: 0, y: -level.settings.gravity, z: 0 } },
    },
    livePhysics: Object.fromEntries(
      physics.filter(([key]) => !CREATION_PHYSICS.has(key) && key !== 'gravity'),
    ),
    audio: project.audio,
  }
}
