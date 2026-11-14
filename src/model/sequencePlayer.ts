import { isAtOrUnder } from '@shared/domain/folder'
import { projectPathOf } from '@/vfs/types'
import { patchedActor } from './edits'
import { createActor } from './factory'
import type { Actor, ActorOf } from './level'
import { assetKindOf, documentStemOf, TRASH } from './project'

/**
 * The project path a Sequence Player names a sequence by — its `sequence`, its `endSequence` —, as
 * the game looks it up and Map Check looks for it: the spaces around it and a leading slash aside;
 * null for none, or one climbing above the project.
 */
export const sequencePathOf = (named: string): string | null => projectPathOf(named.trim())

/**
 * The sequence a Sequence Player plays, as the game looks it up and Map Check looks for it: the
 * name it gives, its spaces aside, and that name's project path (`sequencePathOf`) — null for one
 * climbing above the project, which names no file of it —; null when it names none.
 */
export function playedSequenceOf(
  actor: Pick<ActorOf<'sequencePlayer'>, 'sequence'>,
): { named: string; path: string | null } | null {
  const named = actor.sequence?.trim()
  return named ? { named, path: sequencePathOf(named) } : null
}

/**
 * How the game finds a sequence by a name — `game.sequence(name)`, a Sequence Player's
 * `endSequence` —, for the game to play it and Map Check to say it answers: a sequence by its
 * project path or its file's name (`Intro`), then a Sequence Player of the scene by its own name,
 * the first to claim a name keeping it. A name found as given, else as a path is
 * (`sequencePathOf`): its spaces and a leading slash aside. Null when none answers.
 */
export function sequenceFinder<T>(
  sequences: readonly { path: string; found: T }[],
  players: readonly { name: string; found: T }[],
): (named: string) => T | null {
  const names = new Map<string, T>()
  const claim = (name: string, found: T) => {
    if (!names.has(name)) names.set(name, found)
  }
  for (const { path, found } of sequences) {
    claim(path, found)
    claim(documentStemOf(path), found)
  }
  for (const { name, found } of players) claim(name, found)
  return named => names.get(named) ?? names.get(sequencePathOf(named) ?? named) ?? null
}

/** Whether the game lists `path` among its sequences: a Level Sequence's file, none in the trash. */
export const isListedSequence = (path: string): boolean =>
  assetKindOf(path) === 'levelSequence' && !isAtOrUnder(path, TRASH)

/**
 * How the game finds its start sequence (`GameMode.startSequence`) among the project's files
 * `paths`, for Map Check to say it answers and the Game mode panel to show it: one of the sequences
 * the game lists, by its project path or its file name (`sequenceFinder`) — never a scene's
 * Sequence Player by its name, as no scene holds it. Null when none answers.
 */
export const projectSequenceFinder = (
  paths: Iterable<string>,
): ((named: string) => string | null) =>
  sequenceFinder(
    [...paths].filter(isListedSequence).map(path => ({ path, found: path })),
    [],
  )

/** How a Sequence Player made for a sequence plays it: each setting left out at its default. */
export type SequencePlayerSettings = Pick<
  ActorOf<'sequencePlayer'>,
  'when' | 'loop' | 'playRate' | 'pauseAtEnd'
>

/**
 * A new Sequence Player playing the sequence at `path`, named after its file: a preset placed with
 * its sequence, a sequence of version 1's playback moved onto its scene. Checked as an edit is.
 */
export const sequencePlayerFor = (path: string, settings: SequencePlayerSettings): Actor =>
  patchedActor(createActor('sequencePlayer', { name: documentStemOf(path) }), {
    sequence: path,
    ...settings,
  })
