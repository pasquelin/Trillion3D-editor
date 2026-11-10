import { create } from 'zustand'
import { gameModeOf, type GameMode } from '@/model/gameMode'
import type { Level, Vec3 } from '@/model/level'
import { sameValues } from '@/helpers/objects'
import { isPawnPath, pawnSpawnOf, readPawn, withPawnAt, type PawnFile } from '@/model/pawn'
import { isPawnDocument, useLevelStore } from '@/stores/level'
import { onFileChange, useProjectStore } from '@/stores/project'
import { editorAssets } from '@/vfs/projectUrls'

/**
 * What a scene's view shows at the Player Start the game begins at: the pawn Play spawns there —
 * its body, its capsule, its arm and camera —, drawn where it will stand, as a placed instance of
 * a pawn is seen in its level. The start itself is a mark; the pawn is edited in its own tab. Read as Play
 * reads it, the unsaved edits of its open tab included, and read again when its file is written or
 * its tab is left — what was read shown until then.
 */

const usePawnFiles = create<{ files: Readonly<Record<string, PawnFile | null>> }>(() => ({
  files: {},
}))

/** The last level shown with its pawn: the same object while neither changed. */
let shown: { level: Level; file: PawnFile; with: Level } | null = null
/** The reading each pawn asked of the view waits for: a later one answers for the earlier. */
const readings = new Map<string, number>()
let readCount = 0

/** The pawn `path` read, what was read of it shown until the new reading lands. */
function read(path: string): void {
  const reading = ++readCount
  readings.set(path, reading)
  void readPawn(at => editorAssets.read(at), path).then(pawn => {
    if (readings.get(path) !== reading) return
    // A pawn read again unchanged keeps its object: what the view drew of it stands.
    const { files } = usePawnFiles.getState()
    if (path in files && sameValues(files[path], pawn)) return
    usePawnFiles.setState(state => ({ files: { ...state.files, [path]: pawn } }))
  })
}

/** The pawn `path` read again, when the view has asked for it. */
const readAgain = (path: string) => {
  if (readings.has(path)) read(path)
}

const forget = () => {
  readings.clear()
  shown = null
  usePawnFiles.setState({ files: {} })
}
// Another project: nothing of the last one's pawns.
useProjectStore.subscribe((state, before) => {
  if (state.fs !== before.fs) forget()
})
// A pawn written or removed: that one read again.
onFileChange(({ path, kind }) => {
  if (kind !== 'mkdir' && isPawnPath(path)) readAgain(path)
})
// A pawn edited in its tab and left: read again, its unsaved edits included.
useLevelStore.subscribe((state, before) => {
  if (state.document !== before.document && isPawnDocument(before.document) && before.path)
    readAgain(before.path)
})

/** Calls `listener` whenever a pawn the view shows was read again. */
export const onPawnPreview = (listener: () => void): (() => void) =>
  usePawnFiles.subscribe(listener)

/**
 * `level` with the pawn its game mode plays on foot drawn at the Player Start the game begins at,
 * as Play spawns it there (`pawnSpawnOf`): the other starts, where a scene change arrives, stay
 * marks — one body and one camera in the view, as in the game. As it is while the pawn is read,
 * then drawn again. The same object for the same level and pawn, so that what follows the view
 * (its models' animation) sees it unchanged.
 */
export function previewedLevel(level: Level, game: GameMode | undefined): Level {
  const spawn = pawnSpawnOf(level, gameModeOf(game, level.settings).player)
  if (!spawn) return level
  const file = usePawnFiles.getState().files[spawn.path]
  if (!readings.has(spawn.path)) read(spawn.path)
  if (!file) return level
  if (shown?.level === level && shown.file === file) return shown.with
  const spawned = withPawnAt(level, file, spawn.startId)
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
