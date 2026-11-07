import { NEUTRAL_ADJUSTMENTS, type AdjustmentStack } from './adjustments'
import type { SphericalAngles } from './angles'
import type { AssetGeneration } from './cloudAsset'
import { nameOf, parentOf } from './folder'

/**
 * A skybox — ported from AI Desktop Studio: one equirectangular picture, or here a 360° video as
 * the engine's own examples play, and the six square faces derived from it for an export.
 */

/** Cube map faces, in the order every table below keys off. */
export type CubeFace = 'px' | 'nx' | 'py' | 'ny' | 'pz' | 'nz'

export const CUBE_FACES: readonly CubeFace[] = ['px', 'nx', 'py', 'ny', 'pz', 'nz']

/** The interchange name of each face: engines name faces by where they sit, not by their axis. */
type FaceLabel = 'Rt' | 'Lf' | 'Up' | 'Dn' | 'Ft' | 'Bk'

const FACE_LABELS: Record<CubeFace, FaceLabel> = {
  px: 'Rt',
  nx: 'Lf',
  py: 'Up',
  ny: 'Dn',
  pz: 'Ft',
  nz: 'Bk',
}

/** Where each face sits on the 4:3 cross, in cells from the top-left of a 4×3 grid. */
export const CROSS_CELLS: Record<CubeFace, { column: number; row: number }> = {
  py: { column: 1, row: 0 },
  nx: { column: 0, row: 1 },
  pz: { column: 1, row: 1 },
  px: { column: 2, row: 1 },
  nz: { column: 3, row: 1 },
  ny: { column: 1, row: 2 },
}

export const CROSS_COLUMNS = 4
export const CROSS_ROWS = 3

type FaceAxis = readonly [number, number, number]

/**
 * The basis of one face: where its centre points, where a pixel travels as the picture goes right,
 * and where it travels as the picture goes UP. The OpenGL cube map axes, which every engine named
 * in `FACE_LABELS` samples: a face drawn on any other basis lands mirrored or a quarter turn out.
 */
export const FACE_BASES: Record<CubeFace, { forward: FaceAxis; right: FaceAxis; up: FaceAxis }> = {
  px: { forward: [1, 0, 0], right: [0, 0, -1], up: [0, 1, 0] },
  nx: { forward: [-1, 0, 0], right: [0, 0, 1], up: [0, 1, 0] },
  py: { forward: [0, 1, 0], right: [1, 0, 0], up: [0, 0, -1] },
  ny: { forward: [0, -1, 0], right: [1, 0, 0], up: [0, 0, 1] },
  pz: { forward: [0, 0, 1], right: [1, 0, 0], up: [0, 1, 0] },
  nz: { forward: [0, 0, -1], right: [-1, 0, 0], up: [0, 1, 0] },
}

/** The sun, as two angles rather than a position: the viewport drags one end, the panel types the other. */
export type SunSettings = SphericalAngles & {
  intensity: number
  /** Hex, the form the light descriptors already use. */
  color: string
}

export const DEFAULT_SUN: SunSettings = {
  elevation: Math.PI / 6,
  azimuth: 0,
  intensity: 1,
  color: '#ffffff',
}

/** How the same data is drawn. Only `immersive` is a 3D scene; the rest are flat layouts. */
export type SkyboxView = 'immersive' | 'equirect' | 'cross' | 'faces'

export const SKYBOX_VIEWS: readonly SkyboxView[] = ['immersive', 'equirect', 'cross', 'faces']

export const MIN_FIELD_OF_VIEW = 50
export const MAX_FIELD_OF_VIEW = 110
export const DEFAULT_FIELD_OF_VIEW = 75

/** Face sizes offered on export. Powers of two: engines sample cube maps by hardware. */
export const FACE_SIZES: readonly number[] = [512, 1024, 2048]

/** The two ways out that are ONE picture rather than six, and carry a range eight bits cannot. */
export type SkyPanorama = 'sky.hdr' | 'sky.exr'

export const SKY_PANORAMAS: readonly SkyPanorama[] = ['sky.hdr', 'sky.exr']

/** The six files an export writes: `<name>_Rt`… what an engine's importer matches on. */
export function faceFileNames(name: string): { face: CubeFace; name: string }[] {
  return CUBE_FACES.map(face => ({ face, name: `${name}_${FACE_LABELS[face]}` }))
}

/** A face's file name as an export writes it (`faceFileNames`): its base, its label, an extension. */
const FACE_NAME = new RegExp(
  `^(.*)_(${CUBE_FACES.map(face => FACE_LABELS[face]).join('|')})(\\.[^.]*)?$`,
)

/**
 * The paths that are faces of an exported set: one folder holding all six `<base>_Rt`… with the
 * same base — one sixth of a sky, no panorama to hang. A lone `Peak_Up.png` is a picture like any
 * other. The one rule for a face, wherever a sky picture is told from one.
 */
export function exportedFaces(paths: readonly string[]): ReadonlySet<string> {
  const sets = new Map<string, { labels: Set<string>; paths: string[] }>()
  for (const path of paths) {
    const [, base, label] = FACE_NAME.exec(nameOf(path)) ?? []
    if (base === undefined || label === undefined) continue
    // Folder and base together: `Dusk/Dusk_Rt.png` and `Dawn/Dusk_Rt.png` are two sets.
    const key = JSON.stringify([parentOf(path), base])
    const set = sets.get(key) ?? { labels: new Set<string>(), paths: [] }
    set.labels.add(label)
    set.paths.push(path)
    sets.set(key, set)
  }
  const whole = [...sets.values()].filter(set => set.labels.size === CUBE_FACES.length)
  return new Set(whole.flatMap(set => set.paths))
}

export type SkyboxEnvironment = {
  /** Multiplies the image-based lighting the test objects and the ground receive. */
  intensity: number
  showBackground: boolean
}

export const DEFAULT_ENVIRONMENT: SkyboxEnvironment = { intensity: 1, showBackground: true }

/**
 * What a sky's `.gltf` holds. The view, the field of view and the test objects are deliberately
 * absent: they are how the document is being looked at right now, not what it is.
 */
export type SkyboxContent = {
  /** The project path of the equirectangular picture or video. `null` until one is hung. */
  source: { path: string } | null
  adjustments: AdjustmentStack
  sun: SunSettings
  environment: SkyboxEnvironment
  /** What produced the picture, stated once: read out in the panel, never a form. */
  generation?: Omit<AssetGeneration, 'params'>
}

export function createSkyboxContent(): SkyboxContent {
  return {
    source: null,
    adjustments: { ...NEUTRAL_ADJUSTMENTS },
    sun: { ...DEFAULT_SUN },
    environment: { ...DEFAULT_ENVIRONMENT },
  }
}
