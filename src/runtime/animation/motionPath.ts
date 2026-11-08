import { nameOf } from '@shared/domain/folder'
import { GLTF_FILE, isGltfPath } from '../gltfContainer'

/** A motion file a clip may name: a project path to a glTF. */
export const isMotionPath = isGltfPath

/** A motion file's name: `Run` for `Animations/Run.glb`. A script may name any string. */
export const motionNameOf = (path: string): string => nameOf(path).replace(GLTF_FILE, '')
