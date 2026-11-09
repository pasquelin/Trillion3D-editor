import { create } from 'zustand'
import { AI_FOLDER } from '@shared/domain/project'
import { encodePng, type RgbaImage } from '@shared/domain/png'
import type { CanvasSelection } from '@/engines/canvas/canvasSelection'
import { layerById, type CanvasState } from '@/engines/canvas/canvasState'
import type { Size } from '@/engines/core/geometry'
import { splitName } from '@/features/content/fileOps'
import type { GenerationInput } from '@/generation/generationInputs'
import { projectPathsOf } from '@/services/provider/assetInputs'
import { canvasEntryOf, canvasPathOf } from '@/stores/canvases'
import { projectFs } from '@/stores/project'
import { basename, joinPath } from '@/vfs/types'
import type { AiEdit } from './aiEdits'
import { readyCanvasHost, type CanvasHost } from './canvasHosts'

/**
 * What a picture hands the Generator: its pixels, written as a file the generation names
 * (`project:<path>`), and for a model edit the mask of what to repaint. One at a time, for the
 * picture it was taken from — its reading, which follows its file when it moves — and shown in the
 * Generator only while that picture is in front.
 */

/** Which pixels of a picture are handed over: the whole as it shows, or its active layer alone. */
export type PictureSource = 'picture' | 'layer'

export const PICTURE_SOURCES: readonly PictureSource[] = ['picture', 'layer']

export type PictureOffer = {
  /** The picture's reading (`CanvasEntry.generation`): what its result lands in. */
  generation: number
  from: PictureSource
  /** The model edit that wrote it (`image.prepareAiEdit`), or null for a plain source. */
  edit: AiEdit | null
  /** The pixels, a project path. */
  image: string
  /** White where the model repaints, a project path; null when the whole picture is handed. */
  mask: string | null
  /**
   * Regenerate's: the selection its mask was drawn from, feather and all — the landed layer's
   * mask, as prepared, whatever is selected since.
   */
  selection?: Exclude<CanvasSelection, null>
}

export const usePictureOffer = create<{ offer: PictureOffer | null }>(() => ({ offer: null }))

export const setPictureOffer = (offer: PictureOffer | null): void =>
  usePictureOffer.setState({ offer })

/** The offer standing, while the picture it was taken from is still held; null otherwise. */
export function standingOffer(): PictureOffer | null {
  const { offer } = usePictureOffer.getState()
  return offer && canvasPathOf(offer.generation) !== null ? offer : null
}

/** The offer of the picture held at `path`, or null: none, or another picture's. */
export function offerOf(
  offer: PictureOffer | null,
  generation: number | null,
): PictureOffer | null {
  return offer && offer.generation === generation ? offer : null
}

/** What an offer hands the Generator, as its Sources section lists them: the pixels, then the mask. */
export function offeredInputs(offer: PictureOffer): GenerationInput[] {
  const input = (role: GenerationInput['role'], path: string): GenerationInput => ({
    role,
    kind: 'image',
    path,
    label: basename(path),
    origin: 'picture',
  })
  return [input('source', offer.image), ...(offer.mask ? [input('mask', offer.mask)] : [])]
}

/**
 * Takes the offer back when `path` is one of its files — the ✕ of its row in the Generator
 * (`generator.dropSource`). Answers whether it did.
 */
export function dropOfferedFile(path: string): boolean {
  const { offer } = usePictureOffer.getState()
  if (!offer || (path !== offer.image && path !== offer.mask)) return false
  setPictureOffer(null)
  return true
}

/**
 * Where the file `what` of the picture at `picture` is written (`AI_FOLDER`, which Images never
 * lists): `.ai/Wall regenerate mask.png`. One file per picture and per use, written over by the
 * next: they are uploaded the moment a generation is sent.
 */
export const offerFile = (picture: string, what: string): string =>
  joinPath(AI_FOLDER, `${splitName(basename(picture))[0]} ${what}.png`)

/**
 * `image` laid over a transparent picture of `size`, its top-left corner at `left`, `top`: a
 * layer's pixels (`layerPictures` reads only the part of the picture it covers) as a picture of
 * the whole, where the model's answer lands back in place.
 */
export function placedIn(
  size: Size,
  { left, top, image }: { left: number; top: number; image: RgbaImage },
): RgbaImage {
  const pixels = new Uint8ClampedArray(size.width * size.height * 4)
  const from = Math.max(0, -left)
  const to = Math.min(image.width, size.width - left)
  for (let row = 0; row < image.height && to > from; row += 1) {
    const y = top + row
    if (y < 0 || y >= size.height) continue
    const start = (row * image.width + from) * 4
    pixels.set(
      image.pixels.subarray(start, start + (to - from) * 4),
      (y * size.width + left + from) * 4,
    )
  }
  return { width: size.width, height: size.height, pixels }
}

/**
 * The pixels handed over, as a PNG: the picture as its tab shows it, or the active layer alone as
 * it shows — placed, masked and graded — over a transparent picture of the same size.
 */
export async function snapshotOf(
  host: CanvasHost,
  state: CanvasState,
  from: PictureSource,
): Promise<Uint8Array> {
  const unready = new Error('The picture has not finished opening: nothing was handed over')
  if (from === 'picture') {
    const flat = await host.flatten()
    if (!flat) throw unready
    return flat
  }
  const pictures = host.layerPictures()
  if (!pictures) throw unready
  const active = layerById(state, state.activeLayerId)
  for (const picture of pictures)
    if (picture.layerId === active?.id) return encodePng(placedIn(state, picture))
  // Drawn nowhere — nothing painted on it yet: what is handed is what it shows, nothing.
  const { width, height } = state
  return encodePng({ width, height, pixels: new Uint8ClampedArray(width * height * 4) })
}

/**
 * The offer's pixels taken again, as a generation that names them is sent: a plain source is the
 * picture as it is when Generate is pressed, not as it was when it was chosen. A model edit's are
 * left as prepared — its mask was drawn for those pixels.
 */
export async function refreshOffer(body: Record<string, unknown>): Promise<void> {
  const offer = standingOffer()
  if (!offer || offer.edit !== null || !projectPathsOf(body).has(offer.image)) return
  const at = canvasPathOf(offer.generation)
  if (!at) return
  const host = await readyCanvasHost(at)
  const state = canvasEntryOf(at)?.state
  if (state) await projectFs().write(offer.image, await snapshotOf(host, state, offer.from))
}
