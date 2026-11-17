import type { ActorOf, Level } from './level'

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
 * The player's own camera: the first camera actor of its Player Start's subtree (`own`) — or of an
 * avatar's root in the avatar's own tab. Its optics are the game's, and through the eyes its place is
 * where the camera stands (`character.ts`, `rigAids.ts`), as a camera component placed on a
 * character.
 */
export function playerCameraOf(
  level: Level,
  own: ReadonlySet<string>,
): ActorOf<'camera'> | undefined {
  return level.actors.find(
    (actor): actor is ActorOf<'camera'> => actor.kind === 'camera' && own.has(actor.id),
  )
}
