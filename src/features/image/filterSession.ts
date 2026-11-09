import type { PaintSurface } from '@/engines/canvas/canvasEngineSupport1'
import type { PictureFilterId } from '@/engines/canvas/pictureFilter'
import type { Size } from '@/engines/core/geometry'
import { i18n } from '@/i18n/i18n'
import { useCanvases } from '@/stores/canvases'
import { filteringOf, selectionOf, toolOf, useCanvasViews } from '@/stores/canvasViews'
import { writeLog } from '@/stores/editor'
import { coloursOf } from './actionSupport'
import { canvasHost } from './canvasHosts'
import { useFilterMemory } from './filterMemory'
import { filterSettingsOf, pictureFilterOf, type PendingFilter } from './filterSettings'
import { GESTURE_WAIT, REFUSAL_KEYS } from './layerRules'

/**
 * A filter being set on a picture, from its row of the Filter menu (`image.showFilter`) to ✓ or ✕
 * — its settings in Details, its result on the canvas, shown again at the next frame whenever what
 * it reads changes: its settings, the selection, and for Clouds the tab's two colours. It is let
 * go, never applied, on what would leave that result over pixels it no longer matches, as a crop
 * frame goes when another tool is armed: another tool, the brush moved onto the mask or off it,
 * and any edit of the picture or of its history — a stroke, an undo, another layer armed.
 */

/**
 * Starts setting `filter` on the layer and surface named, on the settings it was last applied with
 * (`useFilterMemory`) and its defaults for `picture`. The crop frame goes: ⏎ answers one of them.
 */
export function startFilter(
  path: string,
  filter: PictureFilterId,
  aim: { layerId: string; surface: PaintSurface },
  picture: Size,
): void {
  const given = useFilterMemory.getState().settings[filter] ?? {}
  const views = useCanvasViews.getState()
  views.setCropFrame(path, null)
  views.setFiltering(path, { filter, settings: filterSettingsOf(filter, given, picture), ...aim })
}

type Views = ReturnType<typeof useCanvasViews.getState>

/** One preview a frame per picture, however fast a slider is dragged: the last settings win. */
const due = new Map<string, number>()

function showSoon(path: string): void {
  if (due.has(path)) return
  const frame = requestAnimationFrame(() => {
    due.delete(path)
    void show(path)
  })
  due.set(path, frame)
}

/**
 * The picture's filter being set, as it looks now on its canvas — or its own pixels again. A
 * gesture by hand under way in its tab — a pan, a stroke begun before the filter — is waited out
 * first, as every edit waits for it (`handsFree`): shown over it, the preview would be refused, and
 * the filter let go.
 */
async function show(path: string): Promise<void> {
  const host = canvasHost(path)
  if (!host) return
  if (!filteringOf(useCanvasViews.getState(), path)) return host.endFilterPreview()
  await host.handsFree(GESTURE_WAIT)
  // What is set now: a slider may have moved, or the filter gone, while the hand was down.
  const pending = filteringOf(useCanvasViews.getState(), path)
  if (!pending) return host.endFilterPreview()
  const { filter, settings, layerId, surface } = pending
  const run = pictureFilterOf(filter, settings, coloursOf(path))
  const refused = host.previewFilter(layerId, run, surface)
  if (!refused) return
  // Shown nowhere, it could not be applied either: said, and let go.
  writeLog('warning', 'image', `${path} — ${i18n.t(REFUSAL_KEYS[refused])}`)
  useCanvasViews.getState().setFiltering(path, null)
}

/** Another tool armed, or the brush moved onto the mask or off it: the filter is let go. */
function lettingGo(now: Views, before: Views, path: string): boolean {
  const tool = toolOf(now, path)
  const was = toolOf(before, path)
  return tool.armed !== was.armed || tool.paintsMask !== was.paintsMask
}

/** What the result reads beyond its settings changed: the selection, Clouds' colours. */
function reread(now: Views, before: Views, path: string, pending: PendingFilter): boolean {
  if (selectionOf(now, path) !== selectionOf(before, path)) return true
  if (pending.filter !== 'clouds') return false
  const tool = toolOf(now, path)
  const was = toolOf(before, path)
  return tool.brush.color !== was.brush.color || tool.background !== was.background
}

useCanvasViews.subscribe((now, before) => {
  if (now.sessions === before.sessions) return
  for (const path of Object.keys({ ...before.sessions, ...now.sessions })) {
    const pending = filteringOf(now, path)
    const was = filteringOf(before, path)
    if (pending && was && lettingGo(now, before, path)) now.setFiltering(path, null)
    else if (pending !== was || (pending && reread(now, before, path, pending))) showSoon(path)
  }
})

// Any edit of the picture or of its history lets the filter go: what it shows was worked out on
// pixels and a stack that are no longer there.
useCanvases.subscribe((now, before) => {
  if (now.entries === before.entries) return
  const views = useCanvasViews.getState()
  for (const [path, entry] of Object.entries(now.entries)) {
    const was = before.entries[path]
    if (!was || !filteringOf(views, path)) continue
    if (entry.state !== was.state || entry.history !== was.history) views.setFiltering(path, null)
  }
})
