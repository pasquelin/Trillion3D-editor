import { encodePng } from '@shared/domain/png'
import { exrFromPicture } from '@shared/domain/openExr'
import { encodeRgbe } from '@shared/domain/rgbe'
import { faceFileNames, type SkyboxContent, type SkyPanorama } from '@shared/domain/skybox'
import type { TaskWatch } from '@shared/domain/taskProgress'
import { encodeBytes, gradeLinear, turnOf } from '@/runtime/sky/grading'
import { faceTable, sampleInto, type LinearPanorama } from '@/runtime/sky/panorama'
import { openPicture } from '@/runtime/sky/panoramaSource'
import { sampleFace } from './skyboxProjection'

/**
 * A sky on its way to the files somebody will hand to an engine — AI Desktop Studio's `exportPort`.
 * What the viewport shows is not what leaves: the viewer grades at most 2048 wide, an export grades
 * at the source's own resolution and samples THAT, so a 4K panorama does not reach a 2048 face
 * through a reduction it never had to go through.
 */
export type SkyboxExportCommand =
  { kind: 'faces'; size: number } | { kind: 'panorama'; target: SkyPanorama }

type SkyboxExportFile = { name: string; extension: string; bytes: Uint8Array }

const PANORAMA_EXTENSION: Record<SkyPanorama, string> = { 'sky.hdr': '.hdr', 'sky.exr': '.exr' }

/** A long job must let the window breathe between its long steps. */
const breathe = () => new Promise(resolve => setTimeout(resolve))

/**
 * Turns the horizon in place, so the file holds the sky as the viewer shows it: a turn moves along
 * the rows only, so each row is read from a copy of itself, and a sky of 8K needs no second one.
 */
function turnInPlace(image: LinearPanorama, turn: number): void {
  const shift = (turn - Math.floor(turn)) * image.width
  if (shift === 0) return
  const { width, height, pixels } = image
  const row: LinearPanorama = { width, height: 1, pixels: new Float32Array(width * 4) }
  for (let y = 0; y < height; y++) {
    const start = y * width * 4
    row.pixels.set(pixels.subarray(start, start + width * 4))
    for (let x = 0; x < width; x++) {
      const at = start + x * 4
      sampleInto(row, (x + 0.5 + shift) / width, 0.5, pixels, at)
      pixels[at + 3] = 1
    }
  }
}

/** Reading and grading the picture, before the first file: they are most of a large sky's wait. */
const STEPS_BEFORE_FILES = 2

async function facesOf(
  image: LinearPanorama,
  turn: number,
  name: string,
  size: number,
  watch?: TaskWatch,
) {
  const names = faceFileNames(name)
  const files: SkyboxExportFile[] = []
  // One of each for the six faces: every face fills them whole, and its file is encoded before
  // the next is sampled.
  const table = new Float32Array(size * size * 2)
  const pixels = new Float32Array(size * size * 4)
  const shown = new Uint8ClampedArray(size * size * 4)
  for (const { face, name: fileName } of names) {
    await breathe()
    watch?.signal?.throwIfAborted()
    sampleFace(image, faceTable(face, size, undefined, table), turn, pixels, {
      size,
      start: 0,
      stride: size * 4,
      alpha: 1,
    })
    await breathe()
    const bytes = encodePng({ width: size, height: size, pixels: encodeBytes(pixels, shown) })
    files.push({ name: fileName, extension: '.png', bytes })
    watch?.onStep?.(STEPS_BEFORE_FILES + files.length, STEPS_BEFORE_FILES + names.length)
  }
  return files
}

/**
 * The sky's files: six faces, PNG, named as an engine's importer matches them, or one panorama that
 * keeps the range. Graded here from the source file, never from what a viewer holds. `watch` hears
 * each step and stops it between two; a face takes a second at 2048, and is the finest it can be.
 */
export async function renderSkyboxFiles(
  content: SkyboxContent,
  name: string,
  command: SkyboxExportCommand,
  readFile: (path: string) => Promise<Uint8Array>,
  watch?: TaskWatch,
): Promise<SkyboxExportFile[]> {
  if (!content.source) throw new Error('The sky has no picture to export')
  const { path } = content.source
  // A panorama is one file: the same two steps before it, and it counts as the third.
  const stepsAhead = command.kind === 'faces' ? faceFileNames(name).length : 1
  const step = (done: number) => watch?.onStep?.(done, STEPS_BEFORE_FILES + stepsAhead)
  // Of a film, its first frame: a file is a picture.
  const source = await openPicture(path, await readFile(path))
  step(1)
  watch?.signal?.throwIfAborted()
  await breathe()
  const { width, height } = source
  // The source is the export's own, read for it alone: a picture of range is graded where it lies.
  const own = source.pixels instanceof Float32Array ? source.pixels : undefined
  const graded: LinearPanorama = {
    width,
    height,
    pixels: gradeLinear(source, content.adjustments, own),
  }
  const turn = turnOf(content.adjustments)
  step(STEPS_BEFORE_FILES)

  if (command.kind === 'faces') return facesOf(graded, turn, name, command.size, watch)

  await breathe()
  watch?.signal?.throwIfAborted()
  turnInPlace(graded, turn)
  const bytes =
    command.target === 'sky.exr'
      ? exrFromPicture(width, height, graded.pixels)
      : encodeRgbe(graded.pixels, width, height)
  step(STEPS_BEFORE_FILES + 1)
  return [{ name, extension: PANORAMA_EXTENSION[command.target], bytes }]
}
