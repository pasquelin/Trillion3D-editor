import {
  endLivePicture,
  onSkyHang,
  showLiveLight,
  showLivePicture,
  widestHung,
} from '@/stores/livePictures'
import { isCanvasDirty, useCanvases } from '@/stores/canvases'
import { useProjectStore } from '@/stores/project'
import { i18n } from '@/i18n/i18n'
import { writeLog } from '@/stores/editor'
import { PNG } from '@/engines/canvas/canvasEngineSupport1'
import { composedRule } from '@/engines/canvas/paintRule'
import { isModelImage } from '@/model/modelImage'
import { canvasHost } from './canvasHosts'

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

/** Shows the picture at `path` as its tab draws it, while it is unsaved; else its file again. */
async function show(path: string, at: Showing): Promise<void> {
  at.timer = null
  if (at.making) {
    at.again = true
    return
  }
  const host = canvasHost(path)
  const entry = useCanvases.getState().entries[path]
  if (!host || !entry?.ready || !isCanvasDirty(useCanvases.getState(), path)) return
  // A float picture shows live in a sky alone, which reads its light as painted, as wide as its
  // widest dome: one nothing hangs costs nothing.
  const width = widestHung(path)
  const light = entry.state.depth !== undefined
  if (light && width === null) return
  // Drawn without the gradings it shows, the scene would take a picture the tab does not: its
  // file instead, a live picture shown before let go, said once.
  if (composedRule(entry.state, host.gradesPixels()) === 'gradeNoWebGL') {
    if (!toldUngraded.has(path)) writeLog('warning', 'image', i18n.t('layers.gradeNoWebGL'))
    toldUngraded.add(path)
    at.shown = null
    endLivePicture(path)
    return
  }
  toldUngraded.delete(path)
  at.making = true
  // Saved or let go meanwhile: its file speaks for it again.
  const current = () => showing.get(path) === at && isCanvasDirty(useCanvases.getState(), path)
  try {
    if (light) {
      // Its light, past 1, reduced on the GPU and handed to the skies as it is.
      const painted = host.lightPicture(width ?? undefined)
      if (painted && painted !== at.shown && current()) {
        at.shown = painted
        showLiveLight(path, painted)
      }
      return
    }
    // The flatten a save writes, kept by the engine: the save that follows encodes nothing more.
    const png = await host.flatten(PNG)
    if (png && png !== at.shown && current()) {
      at.shown = png
      showLivePicture(path, png)
    }
  } catch {
    // An engine going down mid-read: the next edit shows it, the file meanwhile.
  } finally {
    at.making = false
    if (at.again) {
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
  endLivePicture(path)
}

let started = false

/**
 * What the image editor paints shows in the scene before it is saved: each picture held unsaved
 * shows its tab's flatten (`stores/livePictures`), a moment after each step — a stroke, an undo, a
 * layer hidden — and its file again once saved, let go, or moved away from. A float picture shows
 * in the skies that hang it, its light handed over as painted (`showLiveLight`).
 */
export function startLivePictures(): void {
  if (started) return
  started = true
  useCanvases.subscribe((state, previous) => {
    if (state.entries === previous.entries) return
    for (const [path, entry] of Object.entries(state.entries)) {
      // Nothing draws a model's image by its path: the scene draws the model's compile, which only
      // a save and a compile change (`ecarts-moteur.md`, « Image d'un modèle compilé »).
      if (isModelImage(path)) continue
      if (!isCanvasDirty(state, path)) {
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
  useProjectStore.subscribe((state, previous) => {
    if (state.fs === previous.fs) return
    for (const path of [...showing.keys()]) stop(path)
  })
  // A sky starting to hang a float picture painted unsaved shows it as painted.
  onSkyHang(path => {
    const state = useCanvases.getState()
    if (state.entries[path]?.ready && isCanvasDirty(state, path)) schedule(path)
  })
}
