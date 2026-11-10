import { gameModeOf, type GameMode } from '@/model/gameMode'
import type { Actor, LevelSettings } from '@/model/level'
import { isModelImage, modelImageFile } from '@/model/modelImage'
import { spawnedPawnFile } from '@/model/pawn'
import { assetOf, jsonStrings, type ProjectAssets } from '@/project/references'

/** The pawn file a scene spawns at its Player Starts: its own game mode's over its project's. */
export const startPawnOf = (
  game: GameMode | undefined,
  settings: LevelSettings,
): string | undefined => spawnedPawnFile(gameModeOf(game, settings).player)

/**
 * What a string an actor stores names of the project: a picture inside a glTF model
 * (`Models/Car.glb#images/2.png`, a mesh of a model open as a scene) as itself, once that model's
 * file is there — `files.open` paints it —, any other the asset it stands for (`assetOf`).
 */
function citedFile(assets: ProjectAssets, text: string): string | null {
  if (!isModelImage(text)) return assetOf(assets, text)
  return assetOf(assets, modelImageFile(text)) === null ? null : text
}

/**
 * The files an actor is made of, as the strings it stores name them, in the order it holds them,
 * the project's alone; a Player Start's, the pawn the scene spawns there (`startPawnOf`) — what the
 * start shows, as a model actor shows its model. The one rule ⌘B shows in the Content Browser
 * (`browsedFiles`) and the Outliner's row opens.
 */
export function actorFiles(
  assets: ProjectAssets,
  actor: Actor | undefined,
  pawn: string | undefined,
): string[] {
  const found: string[] = []
  for (const text of jsonStrings(actor?.kind === 'playerStart' && pawn ? [actor, pawn] : actor)) {
    const file = citedFile(assets, text)
    if (file !== null && !found.includes(file)) found.push(file)
  }
  return found
}

/**
 * An actor's files as the Content Browser lists them, what ⌘B selects there: a picture inside a
 * model is the model.
 */
export const browsedFiles = (
  assets: ProjectAssets,
  actor: Actor | undefined,
  pawn: string | undefined,
): string[] =>
  actorFiles(assets, actor, pawn).map(file => assetOf(assets, modelImageFile(file)) ?? file)
