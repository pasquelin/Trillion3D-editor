import { endLivePicture, showLivePicture } from '@/stores/livePictures'
import { isCanvasDirty, useCanvases } from '@/stores/canvases'
import { useProjectStore } from '@/stores/project'
import { canvasHost } from './canvasHosts'

/**
 * How long a picture's edits must have settled before its look is shown in the scene: a slider of
 * an adjustment pushes a step every frame, and each look is a whole picture read back and encoded.
 */
const SETTLE_MS = 250

type Showing = {
  timer: ReturnType<typeof setTimeout> | null
  /** A look being made: a change meanwhile makes another once it is done. */
  making: boolean
  again: boolean
  /** The bytes last shown: the same flatten handed back — nothing drawn changed — shows nothing. */
  shown: Uint8Array | null
}

const showing = new Map<string, Showing>()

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
  at.making = true
  try {
    // The flatten a save writes, kept by the engine: the save that follows encodes nothing more.
    const png = await host.flatten()
    // Saved or let go meanwhile: its file speaks for it again.
    if (
      png &&
      png !== at.shown &&
      showing.get(path) === at &&
      isCanvasDirty(useCanvases.getState(), path)
    ) {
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
 * layer hidden — and its file again once saved, let go, or moved away from.
 */
export function startLivePictures(): void {
  if (started) return
  started = true
  useCanvases.subscribe((state, previous) => {
    if (state.entries === previous.entries) return
    for (const [path, entry] of Object.entries(state.entries)) {
      if (!isCanvasDirty(state, path)) {
        if (showing.has(path)) stop(path)
        continue
      }
      // A step, or an engine come up under edits made before it — a picture moved, read again.
      const before = previous.entries[path]
      if (entry.history !== before?.history || (entry.ready && !before.ready)) schedule(path)
    }
    for (const path of showing.keys()) if (!(path in state.entries)) stop(path)
  })
  useProjectStore.subscribe((state, previous) => {
    if (state.fs === previous.fs) return
    for (const path of [...showing.keys()]) stop(path)
  })
}
