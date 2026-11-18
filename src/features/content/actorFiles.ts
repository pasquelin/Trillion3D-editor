import { isUnder } from '@shared/domain/folder'
import { gameModeOf, type GameMode } from '@/model/gameMode'
import type { Actor, LevelSettings } from '@/model/level'
import { isModelImage, modelImageFile } from '@/model/modelImage'
import { spawnedAvatarFile } from '@/model/avatar'
import { assetOf, jsonStrings, type ProjectAssets } from '@/project/references'

/** The avatar file a scene spawns at its Player Starts: its own game mode's over its project's. */
export const startAvatarOf = (
  game: GameMode | undefined,
  settings: LevelSettings,
): string | undefined => spawnedAvatarFile(gameModeOf(game, settings).player)

/** What a string an actor stores stands for: an asset of the project, or null. */
type AssetReader = (text: string) => string | null

/**
 * A file an actor names, and the asset the Content Browser lists it as: itself, or for a picture
 * inside a model, the model holding it.
 */
type Cited = { file: string; listed: string }

/**
 * What an actor names of the project, in the order it holds them, as `read` reads a string; a
 * Player Start's, then the avatar the scene spawns there (`startAvatarOf`) — what the start shows, as
 * a model actor shows its model. A picture inside a glTF model (`Models/Car.glb#images/2.png`, a
 * mesh of a model open as a scene) is itself once that model's file is there — `files.open`
 * paints it —, listed as what holds that file.
 */
function citations(
  read: AssetReader,
  actor: Actor | undefined,
  avatar: string | undefined,
): Cited[] {
  const strings = jsonStrings(actor?.kind === 'playerStart' && avatar ? [actor, avatar] : actor)
  return strings.flatMap(text => {
    const listed = read(modelImageFile(text))
    return listed === null ? [] : [{ file: isModelImage(text) ? text : listed, listed }]
  })
}

/** A string read against the project's files: the asset it stands for (`assetOf`). */
function readerOf(assets: ProjectAssets): AssetReader {
  return text => assetOf(assets, text)
}

const unique = (paths: readonly string[]): string[] => [...new Set(paths)]

/**
 * The files an actor is made of (`citations`), the project's alone. `assets` null: the project's
 * files not read yet, where the one file known is the avatar the game mode names — offered at once,
 * kept once the files say it is there. The one rule ⌘B shows in the Content Browser
 * (`browsedFiles`), « Select the actors that use it » greys by (`actorCites`) and the Outliner's
 * row opens.
 */
export function actorFiles(
  assets: ProjectAssets | null,
  actor: Actor | undefined,
  avatar: string | undefined,
): string[] {
  const read: AssetReader = assets ? readerOf(assets) : text => (text === avatar ? text : null)
  return unique(citations(read, actor, avatar).map(one => one.file))
}

/**
 * An actor's files as the Content Browser lists them, what ⌘B selects there: a picture inside a
 * model is the model.
 */
export const browsedFiles = (
  assets: ProjectAssets,
  actor: Actor | undefined,
  avatar: string | undefined,
): string[] => unique(citations(readerOf(assets), actor, avatar).map(one => one.listed))

/**
 * Whether an actor uses an entry of the Content Browser — a file by its path, a compiled model
 * (`manifest`) by its manifest or anything in its folder —, as `browsedFiles` lists them, from
 * the strings alone: its menu greys « Select the actors that use it » on it, synchronously.
 */
export function actorCites(
  actor: Actor,
  entry: { path: string; manifest?: string },
  avatar: string | undefined,
): boolean {
  const read: AssetReader = text => {
    const clean = text.replace(/^\/+/, '')
    const named =
      clean === entry.path || (entry.manifest !== undefined && isUnder(clean, entry.path))
    return named ? entry.path : null
  }
  return citations(read, actor, avatar).some(one => one.listed === entry.path)
}
