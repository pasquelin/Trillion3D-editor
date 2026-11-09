import { psdBytesOf, type PsdLayer } from '@shared/domain/psdDocument'
import {
  isGroup,
  showsAdjustments,
  shownLayers,
  type CanvasState,
  type Layer,
} from '@/engines/canvas/canvasState'
import { i18n } from '@/i18n/i18n'
import { writeLog } from '@/stores/editor'
import { projectFs } from '@/stores/project'
import { engineOf, stackOf } from './actionSupport'
import type { CanvasHost } from './canvasHosts'
import type { PictureEncoding } from '@/engines/canvas/canvasEngineSupport1'
import { freeBeside } from './imageFiles'
import { cleared, type PictureOperationId } from './layerRules'

/**
 * What a picture is exported as, by the operation that does it (`PICTURE_OPERATIONS`): the
 * picture whole — its slices are cut out apart (`sliceActions.ts`).
 */
export type ExportOperation = Exclude<
  Extract<PictureOperationId, `export${string}`>,
  'exportSlices'
>

/** Each export's extension, and the encoding the browser writes a flat one in. */
const EXPORTS: Record<
  ExportOperation,
  { extension: string; type: PictureEncoding['type'] | null }
> = {
  exportPng: { extension: '.png', type: 'image/png' },
  exportJpeg: { extension: '.jpg', type: 'image/jpeg' },
  exportWebp: { extension: '.webp', type: 'image/webp' },
  exportPsd: { extension: '.psd', type: null },
}

/** A layer of the stack with what its groups lay over it: shown only if they all are, faded by each. */
type Placed = { layer: Layer; hidden: boolean; opacity: number }

/** Bottom first, groups folded away: a `.psd` written here keeps its layers side by side. */
function placedLayers(layers: readonly Layer[], hidden = false, opacity = 1): Placed[] {
  return layers.flatMap(layer =>
    isGroup(layer)
      ? placedLayers(layer.children, hidden || !layer.visible, opacity * layer.opacity)
      : [{ layer, hidden: hidden || !layer.visible, opacity: opacity * layer.opacity }],
  )
}

/** Why nothing was exported: the tab's engine does not hold the picture yet. */
const unready = (path: string): Error =>
  new Error(`${path} has not finished opening: nothing was exported`)

/** What the engine draws of each layer for a `.psd` (`layerPictures`). */
type LayerPictures = Exclude<ReturnType<CanvasHost['layerPictures']>, null>

/**
 * The engine's pictures as the file's layers, with what their groups lay over them — taken as they
 * are read, so each is packed before the next is: one layer's pixels are held at a time. `drawn`
 * notes every layer taken, `styled` those whose styles are drawn into their pixels — a `.psd`
 * written here carries no effect of its own, and the look already holds the fill.
 */
function* psdLayers(
  pictures: LayerPictures,
  placed: ReadonlyMap<string, Placed>,
  drawn: Set<string>,
  styled: Set<string>,
): Generator<PsdLayer> {
  for (const { layerId, left, top, image, styled: look } of pictures) {
    const one = placed.get(layerId)
    if (!one) continue
    drawn.add(layerId)
    if (look) styled.add(layerId)
    const { layer, hidden, opacity } = one
    yield {
      name: layer.name,
      opacity: opacity * (look ? 1 : layer.fillOpacity),
      hidden,
      blend: layer.blend,
      clipped: layer.clipped,
      left,
      top,
      image,
    }
  }
}

/**
 * The layers of a `.psd`: each one drawn alone by the engine as it shows under its groups, its
 * adjustments graded in, an adjustment layer left out, over the picture as it is seen — every one
 * read as pixels, none through a PNG, and the picture last: read first, it was held through every
 * layer. A group's adjustments grade what it composes, which layers laid side by side cannot carry:
 * only the picture keeps them, and the group is named among what was left out.
 */
function psdOf(path: string, host: CanvasHost, { width, height, layers }: CanvasState) {
  const pictures = host.layerPictures()
  if (!pictures) throw unready(path)
  const placed = placedLayers(layers)
  const drawn = new Set<string>()
  const styled = new Set<string>()
  const byLayer = new Map(placed.map(one => [one.layer.id, one]))
  const merged = () => {
    const image = host.flattenedPixels()
    if (!image) throw unready(path)
    return image
  }
  const bytes = psdBytesOf(psdLayers(pictures, byLayer, drawn, styled), { width, height }, merged)
  // Only a group whose adjustments showed: shown, under groups all shown.
  const ungraded = shownLayers(layers).filter(layer => isGroup(layer) && showsAdjustments(layer))
  const named = (taken: (id: string) => boolean) =>
    placed.filter(one => taken(one.layer.id)).map(one => one.layer.name)
  const skipped = [...named(id => !drawn.has(id)), ...ungraded.map(layer => layer.name)]
  return { bytes, skipped, rasterized: named(id => styled.has(id)) }
}

/** A flat picture, encoded by the browser from what the engine draws, at a quality for the lossy. */
async function flatOf(path: string, host: CanvasHost, encoding: PictureEncoding) {
  const bytes = await host.flatten(encoding)
  if (!bytes) throw unready(path)
  return { bytes, skipped: [], rasterized: [] }
}

/**
 * The picture as its tab shows it, written beside it under a name no file holds yet — `Wall.jpg`,
 * `Wall 2.png` — never over anything. The picture itself, and its save, are left as they are.
 */
export async function exportPicture(
  path: string | undefined,
  operation: ExportOperation,
  quality: number,
): Promise<{ path: string; skipped: string[]; rasterized: string[] }> {
  const { host, at } = await engineOf(path)
  const { extension, type } = EXPORTS[operation]
  // Refused as its row in File › Export is greyed: a flat one as a flatten is (`composedRule`), a
  // `.psd` on every layer it reads (`psdReads`).
  const stack = cleared(operation, at(), stackOf(at())).state
  const made = type ? await flatOf(at(), host, { type, quality }) : psdOf(at(), host, stack)
  const source = at()
  const target = await freeBeside(source, extension)
  await projectFs().write(target, made.bytes)
  writeLog('info', 'image', i18n.t('image.exported', { source, path: target }))
  return { path: target, skipped: made.skipped, rasterized: made.rasterized }
}
