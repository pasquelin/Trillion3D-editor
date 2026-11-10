import { create } from 'zustand'
import { gameModeOf, type GameMode } from '@/model/gameMode'
import type { Level, Vec3 } from '@/model/level'
import { PawnFile, spawnedPawnFile, withPawnAt } from '@/model/pawn'
import { playerStartOf } from '@/model/playerStart'
import { useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { editorAssets } from '@/vfs/projectUrls'
import { orElse } from '@shared/promises'

/**
 * What a scene's view shows at the Player Start the game begins at: the pawn Play spawns there —
 * its body, its capsule, its arm and camera —, drawn where it will stand, as a placed instance of
 * a pawn is seen in its level. The start itself is a mark; the pawn is edited in its own tab. Read as Play
 * reads it, the unsaved edits of its open tab included, and read again when a file is written or
 * another tab comes forward.
 */

type Read = PawnFile | null

const usePawnFiles = create<{ files: Record<string, Read> }>(() => ({ files: {} }))

/** The pawns asked of the view and not read yet. */
const reading = new Set<string>()

function read(path: string): void {
  if (reading.has(path)) return
  reading.add(path)
  void orElse(editorAssets.read(path), null).then(file => {
    reading.delete(path)
    const parsed = PawnFile.safeParse(file)
    usePawnFiles.setState(state => ({
      files: { ...state.files, [path]: parsed.success ? parsed.data : null },
    }))
  })
}

const forget = () => {
  reading.clear()
  usePawnFiles.setState({ files: {} })
}
// A pawn written, or edited in its tab and left: read again.
useProjectStore.subscribe((state, before) => {
  if (state.filesRevision !== before.filesRevision || state.fs !== before.fs) forget()
})
useLevelStore.subscribe((state, before) => {
  if (state.document !== before.document) forget()
})

/** What has been read so far: a new object whenever a pawn was read again. */
export const pawnPreviewRead = (): unknown => usePawnFiles.getState().files

/** Calls `listener` whenever a pawn the view shows was read again. */
export const onPawnPreview = (listener: () => void): (() => void) =>
  usePawnFiles.subscribe(listener)

/** Whether an actor id is one of a previewed pawn's: under the start it stands on. */
export const previewStartOf = (id: string): string | null => {
  const at = id.indexOf('/')
  return at > 0 ? id.slice(0, at) : null
}

/** The last level shown with its pawn: the same object while neither changed. */
let shown: { level: Level; file: PawnFile; with: Level } | null = null

/**
 * `level` with the pawn its game mode plays on foot drawn at the Player Start the game begins at,
 * as Play spawns it there (`withPawnAt`): the other starts, where a scene change arrives, stay
 * marks — one body and one camera in the view, as in the game. As it is while the pawn is read,
 * then drawn again. The same object for the same level and pawn, so that what follows the view
 * (its models' animation) sees it unchanged.
 */
export function previewedLevel(level: Level, game: GameMode | undefined): Level {
  const pawn = spawnedPawnFile(gameModeOf(game, level.settings).player)
  if (!pawn) return level
  const start = playerStartOf(level)
  if (!start) return level
  const file = usePawnFiles.getState().files[pawn]
  if (file === undefined) read(pawn)
  if (!file) return level
  if (shown?.level === level && shown.file === file) return shown.with
  const spawned = withPawnAt(level, file, start.id)
  shown = { level, file, with: spawned }
  return spawned
}

/** The front level as its view draws it: its pawn at the start the game begins at. */
export const shownLevel = (): Level | null => {
  const { level } = useLevelStore.getState()
  return level && previewedLevel(level, useProjectStore.getState().project?.game)
}

/**
 * Where a pawn's tab first looks from: before it and to its side, a little above — its face, and
 * the arm and camera behind it, in one view. A pawn faces −Z, its root at the origin; the view
 * then frames it whole from that side.
 */
export const PAWN_LOOK: { position: Vec3; target: Vec3 } = {
  position: [3, 2.2, -6],
  target: [0, 1, 0],
}
