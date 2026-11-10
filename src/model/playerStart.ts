import { subtreeIds } from './hierarchy'
import type { Actor, ActorOf, Level } from './level'

/**
 * The Player Start the game begins at: the one whose label the level names
 * (`settings.player.start`, the start's tag), else the first, as before labels.
 */
export function playerStartOf(level: Level): ActorOf<'playerStart'> | undefined {
  const starts = level.actors.filter(
    (actor): actor is ActorOf<'playerStart'> => actor.kind === 'playerStart',
  )
  const wanted = level.settings.player.start
  return (wanted && starts.find(start => start.label === wanted)) || starts[0]
}

/**
 * The player's own camera: the first camera actor under its Player Start — or under a pawn's root
 * in the pawn's own tab. Its optics are the game's, and through the eyes its place is where the
 * camera stands (`character.ts`, `rigAids.ts`), as a camera component placed on a character.
 */
export function playerCameraOf(level: Level, start: Actor): ActorOf<'camera'> | undefined {
  const own = new Set(subtreeIds(level, start.id))
  return level.actors.find(
    (actor): actor is ActorOf<'camera'> => actor.kind === 'camera' && own.has(actor.id),
  )
}
