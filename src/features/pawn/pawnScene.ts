import { z } from 'zod'
import { sceneDocument, studioLevel } from '@/features/document/sceneDocument'
import { PawnFile, pawnFileOf } from '@/model/pawn'
import { levelDocumentState, pawnDocumentKey } from '@/stores/level'
import { projectFs } from '@/stores/project'
import { readJson } from '@/vfs/types'

/**
 * The pawns open in tabs of their own (`sceneDocument`): each read once while it stays open, its
 * actors the level of its document, looked at as a model's tab looks at one — the scenes it is
 * spawned in having their own camera and sky. Refused, saying why, for a file that is no pawn.
 */
export const pawnScenes = sceneDocument({
  kind: 'pawn',
  keyOf: pawnDocumentKey,
  read: async path => {
    const parsed = PawnFile.safeParse(await readJson(projectFs(), path))
    if (!parsed.success) throw new Error(`${path} is no pawn: ${z.prettifyError(parsed.error)}`)
    return studioLevel(parsed.data.name, parsed.data.actors)
  },
})

/** What the pawn `path` holds open, read as its file would be; undefined when it is not open. */
export function heldPawn(path: string): PawnFile | undefined {
  const level = levelDocumentState(pawnDocumentKey(path))?.level
  return level ? pawnFileOf(level.name, level.actors) : undefined
}
