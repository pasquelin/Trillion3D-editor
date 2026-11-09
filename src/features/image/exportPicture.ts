import { psdBytesOf, type PsdLayer } from '@shared/domain/psdDocument'
import { isGroup, type Layer } from '@/engines/canvas/canvasState'
import { i18n } from '@/i18n/i18n'
import { writeLog } from '@/stores/editor'
import { projectFs } from '@/stores/project'
import { engineOf, stackOf } from './actionSupport'
import type { CanvasHost } from './canvasHosts'
import type { PictureEncoding } from '@/engines/canvas/canvasEngineSupport1'
import { freeBeside } from './imageFiles'

/** What a picture is exported as: the extension written, and the bytes it is made of. */
export type ExportFormat = 'png' | 'jpeg' | 'webp' | 'psd'

const EXTENSION: Record<ExportFormat, string> = {
  png: '.png',
  jpeg: '.jpg',
  webp: '.webp',
  psd: '.psd',
}

const MIME: Record<Exclude<ExportFormat, 'psd'>, PictureEncoding['type']> = {
  png: 'image/png',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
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
type LayerPictures = NonNullable<ReturnType<CanvasHost['layerPictures']>>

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
 * The layers of a `.psd`: each one drawn alone by the engine as it shows under its groups, an
 * adjustment layer left out, over the picture as it is seen — every one read as pixels, none
 * through a PNG, and the picture last: read first, it was held through every layer.
 */
function psdOf(path: string, host: CanvasHost) {
  const pictures = host.layerPictures()
  if (!pictures) throw unready(path)
  const { width, height, layers } = stackOf(path)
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
  const named = (taken: (id: string) => boolean) =>
    placed.filter(one => taken(one.layer.id)).map(one => one.layer.name)
  return { bytes, skipped: named(id => !drawn.has(id)), rasterized: named(id => styled.has(id)) }
}

/** A flat picture, encoded by the browser from what the engine draws, at a quality for the lossy. */
async function flatOf(
  path: string,
  host: CanvasHost,
  format: Exclude<ExportFormat, 'psd'>,
  quality: number,
) {
  const bytes = await host.flatten({ type: MIME[format], quality })
  if (!bytes) throw unready(path)
  return { bytes, skipped: [], rasterized: [] }
}

/**
 * The picture as its tab shows it, written beside it under a name no file holds yet — `Wall.jpg`,
 * `Wall 2.png` — never over anything. The picture itself, and its save, are left as they are.
 */
export async function exportPicture(
  path: string | undefined,
  format: ExportFormat,
  quality: number,
): Promise<{ path: string; skipped: string[]; rasterized: string[] }> {
  const { host, at } = await engineOf(path)
  const made = format === 'psd' ? psdOf(at(), host) : await flatOf(at(), host, format, quality)
  const source = at()
  const target = await freeBeside(source, EXTENSION[format])
  await projectFs().write(target, made.bytes)
  writeLog('info', 'image', i18n.t('image.exported', { source, path: target }))
  return { path: target, skipped: made.skipped, rasterized: made.rasterized }
}
