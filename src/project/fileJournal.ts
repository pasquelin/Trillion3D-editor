import type { PathChange } from '@shared/domain/fileOp'
import { PENDING_FILES_FILE } from '@shared/domain/project'
import { isRecord } from '@shared/guards'
import { readText, type FileSystem } from '@/vfs/types'

/**
 * AI Desktop Studio's move journal (`main/project/fileJournal.ts`), over the editor's stores: one
 * line `{"from","to"}` per move, in ADS's file, so a move a session did not finish is finished by
 * whichever of the two applications opens the project next.
 *
 * Written BEFORE the move here, where ADS writes after it: ADS's move is one `rename`, done or not,
 * while neither OPFS nor a picked folder renames — a move is a copy of every file, read back
 * before the original goes. Stopped halfway, only an opening that knows where it was going can
 * finish it, and that is what the journal says. ADS reading it in that window repaths rows a
 * moment early, which its reconciliation pass finds as it finds any file moved outside the studio.
 */

/**
 * What a move that stopped halfway left behind, read back.
 *
 * Pure, and separate from the store for the reason every planner is: an interruption is not
 * something a test can arrange, but the FILE one leaves is — including a last line cut in half.
 * Such a line does not parse, and a line that does not parse is skipped rather than failing the
 * replay: the moves before it are real, and refusing them all over the last one would strand the
 * whole project.
 */
export function replayMoves(body: string): PathChange[] {
  const moves: PathChange[] = []

  for (const line of body.split('\n')) {
    if (!line) continue

    try {
      const parsed: unknown = JSON.parse(line)
      if (!isRecord(parsed)) continue

      const { from, to } = parsed
      if (typeof from === 'string' && typeof to === 'string' && from && to) moves.push({ from, to })
    } catch {
      // A truncated last line, which is exactly what an interrupted append leaves.
    }
  }

  return moves
}

const bodyOf = async (fs: FileSystem): Promise<string> =>
  (await fs.stat(PENDING_FILES_FILE)) ? readText(fs, PENDING_FILES_FILE) : ''

/**
 * Writes down a batch of moves about to be made, in one write.
 *
 * Neither store appends: both commit a write only when it closes, so the journal is written whole
 * and is always a whole number of lines. A half line ADS's append left is closed first, or the
 * first line added would be read as its tail and lost with it.
 */
export async function appendMoves(fs: FileSystem, changes: readonly PathChange[]): Promise<void> {
  if (!changes.length) return
  const held = await bodyOf(fs)
  const closed = held && !held.endsWith('\n') ? `${held}\n` : held
  const lines = changes.map(change => `${JSON.stringify(change)}\n`).join('')
  await fs.write(PENDING_FILES_FILE, `${closed}${lines}`)
}

/** Takes the journal away. Called once the documents agree with the store. */
export async function clearJournal(fs: FileSystem): Promise<void> {
  if (await fs.stat(PENDING_FILES_FILE)) await fs.remove(PENDING_FILES_FILE)
}

/**
 * Finishes the moves a session did not get to finish, and answers how many it caught up on.
 *
 * ADS's `applyJournal`, whose catalogue `repath` is `finish` here: the moves taken to their end in
 * the store, and the documents made to follow. Idempotent by construction, as ADS's is: a move
 * already made leaves nothing at its source to move, so a journal read twice changes nothing the
 * second time — which is what lets this run on every opening without asking whether it is needed.
 */
export async function applyJournal(
  fs: FileSystem,
  finish: (moves: readonly PathChange[]) => Promise<unknown>,
): Promise<number> {
  const moves = replayMoves(await bodyOf(fs))
  if (moves.length) await finish(moves)

  await clearJournal(fs)
  return moves.length
}
