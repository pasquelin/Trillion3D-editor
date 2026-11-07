import type { UiDocument, UiElement, UiSize } from '@shared/domain/ui'
import type { UiImageSizes } from './canvasUiMeasure'
import type { AssetPort } from './uiRenderPort'
import { flattened } from './uiTree'

/**
 * The pictures interfaces name, for whoever draws them: a URL for each project path, and the
 * picture's own size once it is decoded, so an `image` sized `auto` takes the room it needs.
 *
 * ADS hands its measure no picture sizes yet (an `auto` image lays out at nothing until its
 * inspector lot); this answers them, a frame late — `changed` says when one lands.
 */
export type UiPictures = {
  readonly assets: AssetPort
  readonly sizeOf: UiImageSizes
  /** Starts resolving and decoding every picture a document names that is not known yet. */
  want(document: UiDocument): void
  /** Forgets the URLs (a file was replaced); the sizes stay, so nothing jumps meanwhile. */
  reset(): void
}

/** `resolve` answers a URL for a project path, or null when the host cannot serve it. */
type ResolvePicture = (path: string) => string | null | Promise<string | null>

function picturesOf(element: UiElement): readonly string[] {
  const named: string[] = []
  if (element.type === 'image' && element.image.assetId) named.push(element.image.assetId)
  if (element.style.background.kind === 'image' && element.style.background.assetId)
    named.push(element.style.background.assetId)
  return named
}

export function createUiPictures(
  owner: Document,
  resolve: ResolvePicture,
  changed: () => void,
): UiPictures {
  const urls = new Map<string, string | null>()
  const sizes = new Map<string, UiSize>()
  const pending = new Set<string>()

  const measure = (path: string, url: string) => {
    const view = owner.defaultView
    if (!view || sizes.has(path)) return
    const picture = new view.Image()
    picture.onload = () => {
      sizes.set(path, { width: picture.naturalWidth, height: picture.naturalHeight })
      changed()
    }
    picture.src = url
  }

  const start = async (path: string) => {
    pending.add(path)
    try {
      const url = await resolve(path)
      urls.set(path, url)
      if (url) measure(path, url)
    } catch {
      urls.set(path, null)
    } finally {
      pending.delete(path)
      changed()
    }
  }

  return {
    assets: { urlOf: ref => urls.get(ref.id) ?? null },
    sizeOf: path => sizes.get(path) ?? null,
    want(document) {
      for (const element of flattened(document.root))
        for (const path of picturesOf(element))
          if (!urls.has(path) && !pending.has(path)) void start(path)
    },
    reset() {
      urls.clear()
    },
  }
}
