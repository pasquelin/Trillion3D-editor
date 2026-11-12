import {
  endLivePicture,
  onSkyHang,
  showLiveLight,
  showLivePicture,
  isHung,
} from '@/stores/livePictures'
import { heldAsNoFile, isCanvasDirty, useCanvases } from '@/stores/canvases'
import { onProjectChange } from '@/stores/project'
import { i18n } from '@/i18n/i18n'
import { writeLog } from '@/stores/editor'
import { encodingOf, PNG, type PictureEncoding } from '@/helpers/pictureEncoding'
import { modelPictureKind } from './modelPictures'
import { composedRule } from '@/engines/canvas/paintRule'
import { isModelImage, modelImageOf, type ModelImageRef } from '@/model/modelImage'
import { cachesCompiledFrom } from '@/features/compile/sourceModels'
import {
  endModelImage,
  followLoadedModels,
  forgetLoadedModels,
  isShownLive,
  showModelImage,
} from './liveModelImages'
import { canvasHost } from './canvasHosts'
import { holdsLight } from './layerRules'

/**
 * How long a picture's edits must have settled before its look is shown in the scene: a slider of
 * an adjustment pushes a step every frame, and each look is a whole picture read back.
 */
const SETTLE_MS = 250

type Showing = {
  timer: ReturnType<typeof setTimeout> | null
  /** A look being made: a change meanwhile makes another once it is done. */
  making: boolean
  again: boolean
  /**
   * The PNG, or the light, last shown: the same one handed back — nothing drawn changed, a name or
   * a lock — shows nothing.
   */
  shown: object | null
}

const showing = new Map<string, Showing>()

/**
 * The pictures the log was told cannot be shown live without WebGL 2: once each, for as long as
 * that lasts — their gradings gone, or the picture closed, the next time is said again.
 */
const toldUngraded = new Set<string>()

/**
 * Whether the picture at `path`, `dirty` or not, shows as its tab draws it: while it is unsaved —
 * and a model's image, once painted (`showing` holds it), for as long as its tab is open, saved or
 * not: its file reaches the scene only through a compile, which only the painted picture is sure to
 * match (`liveModelImages`); never one read reduced (`heldAsNoFile`), saved beside the
 * model, never into it.
 */
function shows(path: string, dirty: boolean): boolean {
  if (!isModelImage(path)) return dirty
  // Read reduced, it is no picture of the model's: saved beside it, never into it.
  if (heldAsNoFile(path)) return false
  return dirty || showing.has(path)
}

/** The picture at `path` shown as its file again. */
function unshow(path: string): void {
  if (isModelImage(path)) void endModelImage(path)
  else endLivePicture(path)
}

/**
 * Shows `png` as `image`, the image of a model `path` names, in every model compiled from its file
 * now, decoded as the engine reads it — neither premultiplied nor turned —; not when it stopped
 * showing meanwhile (`current`). `bytes` are `type`'s. Whether it was shown.
 */
async function showModelPicture(
  path: string,
  image: ModelImageRef,
  bytes: Uint8Array<ArrayBuffer>,
  type: PictureEncoding['type'],
  current: () => boolean,
): Promise<boolean> {
  const [decoded, models] = await Promise.allSettled([
    createImageBitmap(new Blob([bytes], { type }), {
      premultiplyAlpha: 'none',
      colorSpaceConversion: 'none',
      imageOrientation: 'none',
    }),
    // Read at the first step: later, a model compiled from the file since is reached as it loads.
    isShownLive(path) ? [] : cachesCompiledFrom(image.model),
  ])
  const picture = decoded.status === 'fulfilled' ? decoded.value : null
  // Refused — an engine going down, a read failing —, or no longer shown: the next step tries.
  if (!picture || models.status === 'rejected' || !current()) {
    picture?.close()
    return false
  }
  await showModelImage(path, models.value, image.index, picture, () =>
    cachesCompiledFrom(image.model),
  )
  return true
}

/**
 * Shows the picture at `path` as its tab draws it, while it shows (`shows`); else its file again.
 */
async function show(path: string, at: Showing): Promise<void> {
  at.timer = null
  if (at.making) {
    at.again = true
    return
  }
  const host = canvasHost(path)
  const entry = useCanvases.getState().entries[path]
  const wanted = () => shows(path, isCanvasDirty(useCanvases.getState(), path))
  if (!host || !entry?.ready || !wanted()) return
  // A float picture shows live in a sky alone, which reads its light as painted — a model's image
  // on its models, whatever its depth —: one nothing hangs costs nothing.
  const image = modelImageOf(path)
  const light = !image && holdsLight(entry.state)
  if (light && !isHung(path)) return
  // Drawn without the gradings it shows, the scene would take a picture the tab does not: its
  // file instead, a live picture shown before let go, said once.
  if (composedRule(entry.state, host.gradesPixels()) === 'gradeNoWebGL') {
    if (!toldUngraded.has(path)) writeLog('warning', 'image', i18n.t('layers.gradeNoWebGL'))
    toldUngraded.add(path)
    at.shown = null
    unshow(path)
    return
  }
  toldUngraded.delete(path)
  at.making = true
  // Let go meanwhile — or saved, a picture not a model's —: its file speaks for it again.
  const current = () => showing.get(path) === at && wanted()
  try {
    if (light) {
      // Its light, past 1, handed to the skies as it is.
      const painted = host.lightPicture()
      if (painted && painted !== at.shown && current()) {
        at.shown = painted
        showLiveLight(path, painted)
      }
      return
    }
    // The flatten a save writes, kept: the save that follows encodes nothing more. A model's
    // JPEG or WebP is shown as its save will write it (a JPEG keeps no alpha), not as the layers
    // draw it.
    const encoding = image ? encodingOf(modelPictureKind(path)) : PNG
    const flat = await host.flatten(encoding)
    if (flat && flat !== at.shown && current()) {
      if (!image) {
        at.shown = flat
        showLivePicture(path, flat)
      } else if (await showModelPicture(path, image, flat, encoding.type, current)) at.shown = flat
    }
  } catch {
    // An engine going down mid-read: the next edit shows it, the file meanwhile.
  } finally {
    at.making = false
    // Let go meanwhile — its tab closed —: nothing to show again.
    if (at.again && showing.get(path) === at) {
      at.again = false
      schedule(path)
    }
  }
}

function schedule(path: string): void {
  const at = showing.get(path) ?? { timer: null, making: false, again: false, shown: null }
  showing.set(path, at)
  if (at.timer !== null) clearTimeout(at.timer)
  at.timer = setTimeout(() => void show(path, at), SETTLE_MS)
}

function stop(path: string): void {
  const at = showing.get(path)
  if (at?.timer) clearTimeout(at.timer)
  showing.delete(path)
  unshow(path)
}

let started = false

/**
 * What the image editor paints shows in the scene before it is saved: each picture held unsaved
 * shows its tab's flatten (`stores/livePictures`), a moment after each step — a stroke, an undo, a
 * layer hidden — and its file again once saved, let go, or moved away from. A float picture shows
 * in the skies that hang it, its light handed over as painted (`showLiveLight`); a model's image in
 * every model compiled from its file (`showModelPicture`), until its tab is closed.
 */
export function startLivePictures(): void {
  if (started) return
  started = true
  followLoadedModels()
  useCanvases.subscribe((state, previous) => {
    if (state.entries === previous.entries) return
    for (const [path, entry] of Object.entries(state.entries)) {
      if (!shows(path, isCanvasDirty(state, path))) {
        if (showing.has(path)) stop(path)
        continue
      }
      // A step, or an engine come up under edits made before it — a picture moved, read again.
      const before = previous.entries[path]
      if (entry.history !== before?.history || (entry.ready && !before.ready)) schedule(path)
    }
    for (const path of showing.keys()) if (!(path in state.entries)) stop(path)
    for (const path of toldUngraded) if (!(path in state.entries)) toldUngraded.delete(path)
  })
  onProjectChange(() => {
    for (const path of [...showing.keys()]) stop(path)
    // Another project's models, under paths this one may hold too.
    forgetLoadedModels()
  })
  // A sky starting to hang a float picture painted unsaved shows it as painted.
  onSkyHang(path => {
    const state = useCanvases.getState()
    if (state.entries[path]?.ready && isCanvasDirty(state, path)) schedule(path)
  })
}
