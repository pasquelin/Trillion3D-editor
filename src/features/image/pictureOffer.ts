import { create } from 'zustand'
import type { RgbaImage } from '@shared/domain/png'
import { AI_FOLDER } from '@shared/domain/project'
import type { CanvasSelection } from '@/engines/canvas/canvasSelection'
import { layerById, type CanvasState, type Rect } from '@/engines/canvas/canvasState'
import type { Size } from '@/engines/core/geometry'
import { splitName } from '@/features/content/fileOps'
import type { GenerationInput } from '@/generation/generationInputs'
import { projectPathsOf } from '@/services/provider/assetInputs'
import { useFrontPath } from '@/features/shell/documents'
import { drawingOf, imageDataOf, pngOf } from '@/helpers/pictureEncoding'
import { newId } from '@/helpers/ids'
import { canvasEntryOf, canvasPathOf, useCanvases } from '@/stores/canvases'
import { projectFs } from '@/stores/project'
import { basename, joinPath } from '@/vfs/types'
import type { AiEdit } from './aiEdits'
import { readyCanvasHost, type CanvasHost } from './canvasHosts'
import { cleared } from './layerRules'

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
  /** Its own, in its files' names: two offers never write over each other's (`offerFile`). */
  id: string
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
  /**
   * A model edit's picture as it was prepared: its frame — its size, and where it stands in the
   * picture as it was before the edit grew it (Extend), at 0, 0 otherwise — and that picture's
   * size. The result covers the picture only while it keeps that frame (`aiLanding.ts`).
   */
  prepared?: { frame: Rect; before: Size }
}

/** A new offer's id: a few letters, unique among the offers of a session and of its files. */
export const offerId = (): string => newId().slice(0, 8)

export const usePictureOffer = create<{ offer: PictureOffer | null }>(() => ({ offer: null }))

/** The offer standing, `offer` — the one it replaces has its files removed (`aiLanding.ts`). */
export const setPictureOffer = (offer: PictureOffer | null): void =>
  usePictureOffer.setState({ offer })

/** The offer standing, while the picture it was taken from is still held; null otherwise. */
export function standingOffer(): PictureOffer | null {
  const { offer } = usePictureOffer.getState()
  return offer && canvasPathOf(offer.generation) !== null ? offer : null
}

/**
 * The offer of the picture in front of the image editor — what its Generator shows and sends —,
 * or null: none, or another picture's.
 */
export function useFrontOffer(): PictureOffer | null {
  const picture = useFrontPath('image')
  const reading = useCanvases(state =>
    picture === null ? null : (state.entries[picture]?.generation ?? null),
  )
  return usePictureOffer(({ offer }) => (offer && offer.generation === reading ? offer : null))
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
 * Where the file `what` of the offer `id` of the picture at `picture` is written (`AI_FOLDER`,
 * which Images never lists): `.ai/Wall regenerate mask 3f9a2c1d.png` — the offer's own, so that
 * two pictures of one name, or a second edit, never write over a file a job has yet to upload.
 */
export const offerFile = (picture: string, what: string, id: string): string =>
  joinPath(AI_FOLDER, `${splitName(basename(picture))[0]} ${what} ${id}.png`)

/** What is said of a picture the engine has not drawn yet: nothing of it can be handed over. */
const notOpened = () => new Error('The picture has not finished opening: nothing was handed over')

/** The picture as its tab shows it, as straight pixels, read once: what Extend lays in its frame. */
export function picturePixelsOf(host: CanvasHost): RgbaImage {
  const flat = host.flattenedPixels()
  if (!flat) throw notOpened()
  return flat
}

/**
 * The pixels handed over, as a PNG: the picture as its tab shows it, or the active layer alone as
 * it shows — placed, masked and graded, read alone (`layerPicture`) — laid by the browser over a
 * transparent picture of the same size, where the model's answer lands back in place.
 */
export async function snapshotOf(
  host: CanvasHost,
  state: CanvasState,
  from: PictureSource,
): Promise<Uint8Array> {
  if (from === 'picture') {
    const flat = await host.flatten()
    if (!flat) throw notOpened()
    return flat
  }
  const { canvas, context } = drawingOf(state.width, state.height)
  const active = layerById(state, state.activeLayerId)
  if (active) {
    const picture = host.layerPicture(active.id)
    if (!picture) throw notOpened()
    const { image, left, top } = picture
    // Drawn nowhere — nothing painted on it yet: what is handed is what it shows, nothing.
    if (image.width > 0 && image.height > 0) context.putImageData(imageDataOf(image), left, top)
  }
  return pngOf(canvas)
}

/**
 * The offer a generation sending `body` hands over, as it is sent: a plain source's pixels taken
 * again — the picture as it is when Generate is pressed, not as it was when it was chosen —, a
 * model edit's left as prepared, its mask drawn for those pixels. Refused as `generator.usePicture`
 * is (`cleared`) — an active layer that can no longer be handed, a group or an adjustment armed
 * since, whose transparent picture a model would be paid for. Answers the offer sent, which its job is claimed for
 * (`claimForPicture`) — read before the send: another may stand once it is over —, or null for a
 * body that names none.
 */
export async function refreshOffer(body: Record<string, unknown>): Promise<PictureOffer | null> {
  const offer = standingOffer()
  if (!offer || !projectPathsOf(body).has(offer.image)) return null
  const at = canvasPathOf(offer.generation)
  if (offer.edit !== null || !at) return offer
  const host = await readyCanvasHost(at)
  const state = canvasEntryOf(at)?.state
  if (!state) return offer
  cleared(offer.from === 'picture' ? 'sendPicture' : 'sendLayer', at, state)
  await projectFs().write(offer.image, await snapshotOf(host, state, offer.from))
  return offer
}
