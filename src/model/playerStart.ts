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
