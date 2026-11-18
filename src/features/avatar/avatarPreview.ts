import { create } from 'zustand'
import { gameModeOf, type GameMode } from '@/model/gameMode'
import type { Level, Vec3 } from '@/model/level'
import { sameValues } from '@/helpers/objects'
import {
  isAvatarPath,
  avatarSpawnOf,
  readAvatar,
  withAvatarAt,
  type AvatarFile,
} from '@/model/avatar'
import { isAvatarDocument, useLevelStore } from '@/stores/level'
import { onFileChange, useProjectStore } from '@/stores/project'
import { editorAssets } from '@/vfs/projectUrls'

/**
 * What a scene's view shows at the Player Start the game begins at: the avatar Play spawns there —
 * its body, its capsule, its arm and camera —, drawn where it will stand, as a placed instance of
 * an avatar is seen in its level. The start itself is a mark; the avatar is edited in its own tab. Read as Play
 * reads it, the unsaved edits of its open tab included, and read again when its file is written or
 * its tab is left — what was read shown until then.
 */

const useAvatarFiles = create<{ files: Readonly<Record<string, AvatarFile | null>> }>(() => ({
  files: {},
}))

/** The last level shown with its avatar: the same object while neither changed. */
let shown: { level: Level; file: AvatarFile; with: Level } | null = null
/** The reading each avatar asked of the view waits for: a later one answers for the earlier. */
const readings = new Map<string, number>()
let readCount = 0

/** The avatar `path` read, what was read of it shown until the new reading lands. */
function read(path: string): void {
  const reading = ++readCount
  readings.set(path, reading)
  void readAvatar(at => editorAssets.read(at), path).then(avatar => {
    if (readings.get(path) !== reading) return
    // An avatar read again unchanged keeps its object: what the view drew of it stands.
    const { files } = useAvatarFiles.getState()
    if (path in files && sameValues(files[path], avatar)) return
    useAvatarFiles.setState(state => ({ files: { ...state.files, [path]: avatar } }))
  })
}

/** The avatar `path` read again, when the view has asked for it. */
const readAgain = (path: string) => {
  if (readings.has(path)) read(path)
}

const forget = () => {
  readings.clear()
  shown = null
  useAvatarFiles.setState({ files: {} })
}
// Another project: nothing of the last one's avatars.
useProjectStore.subscribe((state, before) => {
  if (state.fs !== before.fs) forget()
})
// An avatar written or removed: that one read again.
onFileChange(({ path, kind }) => {
  if (kind !== 'mkdir' && isAvatarPath(path)) readAgain(path)
})
// An avatar edited in its tab and left: read again, its unsaved edits included.
useLevelStore.subscribe((state, before) => {
  if (state.document !== before.document && isAvatarDocument(before.document) && before.path)
    readAgain(before.path)
})

/** Calls `listener` whenever an avatar the view shows was read again. */
export const onAvatarPreview = (listener: () => void): (() => void) =>
  useAvatarFiles.subscribe(listener)

/**
 * `level` with the avatar its game mode plays on foot drawn at the Player Start the game begins at,
 * as Play spawns it there (`avatarSpawnOf`): the other starts, where a scene change arrives, stay
 * marks — one body and one camera in the view, as in the game. As it is while the avatar is read,
 * then drawn again. The same object for the same level and avatar, so that what follows the view
 * (its models' animation) sees it unchanged.
 */
export function previewedLevel(level: Level, game: GameMode | undefined): Level {
  const spawn = avatarSpawnOf(level, gameModeOf(game, level.settings).player)
  if (!spawn) return level
  const file = useAvatarFiles.getState().files[spawn.path]
  if (!readings.has(spawn.path)) read(spawn.path)
  if (!file) return level
  if (shown?.level === level && shown.file === file) return shown.with
  const spawned = withAvatarAt(level, file, spawn.startId)
  shown = { level, file, with: spawned }
  return spawned
}

/**
 * Where an avatar's tab first looks from: before it and to its side, a little above — its face, and
 * the arm and camera behind it, in one view. An avatar faces −Z, its root at the origin; the view
 * then frames it whole from that side.
 */
export const AVATAR_LOOK: { position: Vec3; target: Vec3 } = {
  position: [3, 2.2, -6],
  target: [0, 1, 0],
}
