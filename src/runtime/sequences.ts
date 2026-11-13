import type { SequenceHandle } from '@game'
import { documentStemOf } from '@/model/project'
import type { Sequence } from '@/model/sequence'
import { sequenceOf } from '@/model/sequenceFile'
import { messageOf } from '@shared/guards'
import type { DocumentSource } from './build'
import {
  createSequencePlayer,
  type SequencePlayer,
  type SequencePlayerHost,
} from './sequencePlayer'

/** A sequence with the file it was read from. */
export type SequenceModule = { path: string; sequence: Sequence }

/**
 * Every sequence of the game — the project's in play mode, `game/`'s in an exported game; one
 * that cannot be read is said and left out.
 */
export async function loadSequences(
  source: DocumentSource | undefined,
  warn: (text: string) => void,
): Promise<SequenceModule[]> {
  if (!source) return []
  const paths = await source.list().catch(error => {
    warn(`Sequences could not be listed: ${messageOf(error)}`)
    return []
  })
  const read = await Promise.all(
    paths.map(async (path): Promise<SequenceModule[]> => {
      try {
        return [{ path, sequence: sequenceOf(await source.read(path)) }]
      } catch (error) {
        warn(`${path} is not a sequence the game can play: ${messageOf(error)}`)
        return []
      }
    }),
  )
  return read.flat()
}

export type GameSequences = {
  /** `game.sequence`: by file name or project path. */
  find(name: string): SequenceHandle | null
  /** After the scripts and the rig: what the sequences write stands, as the game's last word. */
  step(): void
  dispose(): void
}

/**
 * The sequences of one run of a scene, each on the engine's own sequence player. Those made for
 * this scene with « Play on start » are playing from the first frame, as an auto-play actor is.
 */
export function createGameSequences(
  modules: readonly SequenceModule[],
  levelId: string,
  host: SequencePlayerHost,
): GameSequences {
  const players = new Map<string, SequencePlayer>()
  const lookup = (path: string) => modules.find(one => one.path === path)?.sequence ?? null
  for (const { path, sequence } of modules) {
    const player = createSequencePlayer(documentStemOf(path), sequence, host, { lookup, path })
    players.set(path, player)
    if (sequence.playOnStart && sequence.levelId === levelId) player.handle.play()
  }
  const named = (name: string) =>
    players.get(name) ??
    [...players.entries()].find(([path]) => documentStemOf(path) === name)?.[1] ??
    null

  return {
    find: name => named(name)?.handle ?? null,
    step() {
      for (const player of players.values()) player.rewrite()
    },
    dispose() {
      for (const player of players.values()) player.dispose()
      players.clear()
    },
  }
}
