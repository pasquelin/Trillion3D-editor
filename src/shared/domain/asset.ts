import { isMemberOf } from '../guards'
import { AssetKind } from './assetKind'
import { assetKindOf } from '@/model/project'
import { basename } from '@/vfs/types'

/**
 * The asset the components ported from AI Desktop Studio hand around (`AssetDropTarget`,
 * `AssetField`). ADS's names a row of its catalogue; the editor has no catalogue, so its asset is
 * a project file, and the file's path is its identity — what an `AssetField` writes back.
 *
 * The kinds are the editor's (`AssetKind`): a target says which it takes, the same way ADS's say
 * `image` or `mesh`.
 */
export type AssetType = AssetKind

export type Asset = {
  /** The project path, `Images/Wall.png`: unique, and what a reference stores. */
  id: string
  type: AssetType
  name: string
}

/** Whether a drag or a file announces one of the kinds: asked at each dragover. */
export const isAssetType = isMemberOf(AssetKind.options)

/** The kinds a picture can be drawn from — ADS's `PICTURES`, the editor's textures. */
export const PICTURES: readonly AssetType[] = ['texture']

/** What the fields of a 3D model take: a glTF of meshes, or of motions a clip plays. */
export const MODELS: readonly AssetType[] = ['model']

/** What the fields naming an avatar take. */
export const AVATARS: readonly AssetType[] = ['avatar']

/** What the fields naming a scene take. */
export const SCENES: readonly AssetType[] = ['level']

/** What the fields naming a Level Sequence take. */
export const SEQUENCES: readonly AssetType[] = ['levelSequence']

/** The asset a project file is, its kind read from its name unless the caller already knows it. */
export function assetOfPath(path: string, type: AssetType = assetKindOf(path)): Asset {
  return { id: path, type, name: basename(path) }
}
