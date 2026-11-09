import { z } from 'zod'
import { JsonValue } from '@/model/level'
import { documentStemOf } from '@/model/project'
import { dirname, joinPath } from '@/vfs/types'

/**
 * A scene built as one world (`.t3dworld`, the engine's world driver): its model actors placed by
 * their sources, compiled as one model — one partition, one HLOD over every building. What the
 * runner (`jobs.ts`) and the build (`sceneWorld.ts`) share, kept light.
 */

const WORLD_FORMAT = 'trillion3d-world-1'

/** The world a scene's build compiled, kept beside the engine's cache in the build's folder. */
export const BUILT_WORLD_FILE = 'world.t3dworld'

/** Beside it, the scene's HLOD settings it was built with: what tells the stages changed since. */
export const BUILT_SETTINGS_FILE = 'scene-settings.json'

const Triple = z.tuple([z.number(), z.number(), z.number()])

/** One actor of a world as the editor writes it: its source, its place, its rule. */
const WorldActorEntry = z.object({
  id: z.string(),
  source: z.string(),
  translation: Triple,
  rotation: z.tuple([z.number(), z.number(), z.number(), z.number()]),
  scale: Triple,
  settings: z.record(z.string(), JsonValue).optional(),
})
export type WorldActorEntry = z.infer<typeof WorldActorEntry>

const WorldFile = z.object({ format: z.literal(WORLD_FORMAT), actors: z.array(WorldActorEntry) })

/** The actors of the world file `world`, as the editor writes them. */
export const worldActorsIn = (world: string): WorldActorEntry[] =>
  WorldFile.parse(JSON.parse(world)).actors

/** A world file of `actors`, as a build writes it and reads it back. */
export const worldFileOf = (actors: readonly WorldActorEntry[]): string =>
  `${JSON.stringify({ format: WORLD_FORMAT, actors }, null, 2)}\n`

/** The model sources a world file names, each once. */
export const worldSources = (world: string): string[] => [
  ...new Set(worldActorsIn(world).map(actor => actor.source)),
]

/** Where a scene's build is written: a folder beside the scene, named after it. */
export const sceneHlodFolder = (scene: string): string =>
  joinPath(dirname(scene), `${documentStemOf(scene)}_HLOD`)
