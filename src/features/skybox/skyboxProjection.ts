import {
  CROSS_CELLS,
  CROSS_COLUMNS,
  CROSS_ROWS,
  CUBE_FACES,
  type CubeFace,
  type SkyboxView,
} from '@shared/domain/skybox'
import { sampleInto, type PanoramaImage } from '@/runtime/sky/panorama'

/**
 * The flat ways of looking at one panorama, as AI Desktop Studio's `projectionShader` lays them.
 * Each answers the same question backwards: for this pixel of the frame, which direction of the
 * sphere is it, and where does that direction land in the source? So the six faces are never built
 * into a cube at all: a face is a rectangle whose pixels each ask, and the export asks it too.
 */
export type FlatView = Exclude<SkyboxView, 'immersive'>

const FACES_COLUMNS = 3
const FACES_ROWS = 2

/** The shape each layout wants, so the frame letterboxes it rather than stretching it. */
export const LAYOUT_ASPECT: Record<FlatView, number> = {
  equirect: 2,
  cross: CROSS_COLUMNS / CROSS_ROWS,
  faces: FACES_COLUMNS / FACES_ROWS,
}

type Rectangle = { x: number; y: number; width: number; height: number }

/** The picture placed inside the frame, whole and centred, on the axis the frame has to spare. */
export function fitted(frameWidth: number, frameHeight: number, aspect: number): Rectangle {
  const width = Math.min(frameWidth, frameHeight * aspect)
  const height = width / aspect
  return { x: (frameWidth - width) / 2, y: (frameHeight - height) / 2, width, height }
}

type FaceCell = { face: CubeFace; column: number; row: number }

/** The cells of a layout. Six on a grid of twelve for the cross: the others are holes. */
export function layoutOf(view: Exclude<FlatView, 'equirect'>): {
  columns: number
  rows: number
  cells: FaceCell[]
} {
  if (view === 'cross') {
    return {
      columns: CROSS_COLUMNS,
      rows: CROSS_ROWS,
      cells: CUBE_FACES.map(face => ({ face, ...CROSS_CELLS[face] })),
    }
  }
  return {
    columns: FACES_COLUMNS,
    rows: FACES_ROWS,
    cells: CUBE_FACES.map((face, index) => ({
      face,
      column: index % FACES_COLUMNS,
      row: Math.floor(index / FACES_COLUMNS),
    })),
  }
}

/**
 * One face of the panorama into `out` (4 channels a pixel, `stride` of them a row, from `start`),
 * the horizon turned by `turn` of a full turn: the panorama is read further along its row.
 */
export function sampleFace(
  image: PanoramaImage,
  table: Float32Array,
  turn: number,
  out: Uint8ClampedArray | Float32Array,
  { size, start, stride, alpha }: { size: number; start: number; stride: number; alpha: number },
): void {
  let place = 0
  for (let row = 0; row < size; row++) {
    let at = start + row * stride
    for (let column = 0; column < size; column++) {
      sampleInto(image, table[place] + turn, table[place + 1], out, at)
      out[at + 3] = alpha
      place += 2
      at += 4
    }
  }
}

/**
 * The two slices of an equirectangular picture, turned: the panorama starts `turn` along its row
 * and closes on itself. In shares of its width, source and frame alike.
 */
export function turnedSlices(turn: number): { from: number; to: number; width: number }[] {
  const start = turn - Math.floor(turn)
  if (start === 0) return [{ from: 0, to: 0, width: 1 }]
  return [
    { from: start, to: 0, width: 1 - start },
    { from: 0, to: 1 - start, width: start },
  ]
}
