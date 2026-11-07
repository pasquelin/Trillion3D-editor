import { nameOf } from '@shared/domain/folder'

const MOTION_FILE = /\.(glb|gltf)$/i

/** A motion file a clip may name: a project path to a glTF. */
export const isMotionPath = (clip: string): boolean => MOTION_FILE.test(clip)

/** A motion file's name: `Run` for `Animations/Run.glb`. A script may name any string. */
export const motionNameOf = (path: string): string => nameOf(path).replace(MOTION_FILE, '')
