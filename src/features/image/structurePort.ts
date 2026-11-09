import type { StructurePort } from '@/engines/canvas/commandsSurfaces'
import type { PaintRefusal } from '@/engines/canvas/paintRule'
import { canvasHost, gradesPixelsAt, type CanvasHost } from './canvasHosts'

/**
 * The engine's half of a structural edit of one picture — a merge, a flatten, a duplicate, a crop
 * (`commandsSurfaces.ts`). `path` is read at each call, as every port of a picture reads it: its
 * file can move under its engine. With no engine (the picture not open yet), nothing is kept,
 * and an edit whose pixels the engine draws — a merge, a flatten — is not done, rather than let
 * the stack drop them: refused as it is made, and left out of the history when a redo replays it.
 */
export function structurePort(path: () => string): StructurePort {
  const host = () => canvasHost(path())
  /** The engine's answer, or refused for want of one. */
  const withHost = (ask: (held: CanvasHost) => PaintRefusal | null): PaintRefusal | null => {
    const held = host()
    return held ? ask(held) : 'readBusy'
  }
  return {
    // The engine drawn up to the stack a step starts from: a redo or a history jump reaches it
    // before the store hands it over, and its surfaces with it — the screen drawn once, after.
    sync: state => host()?.stepTo(state),
    keep: (layerIds, owner, departing) => host()?.keepSurfaces(layerIds, owner, departing) ?? null,
    restore: token => host()?.restoreSurfaces(token) ?? false,
    holds: token => host()?.holdsSurfaces(token) ?? false,
    hold: () => host()?.holdStep() ?? (() => undefined),
    release: commandId => host()?.releaseSteps([commandId]),
    dropPictures: layerIds => host()?.dropPictures(layerIds),
    // Before the renderer is up only the menus' greying reads this: no merge nor flatten is ready
    // (`mergeReady`, `flattenReady`), and an action waits for the engine anyway.
    gradesPixels: () => gradesPixelsAt(path()),
    mergeReady: (belowId, aboveIds) => withHost(one => one.mergeReady(belowId, aboveIds)),
    mergeInto: (belowId, aboveIds) => withHost(one => one.mergeInto(belowId, aboveIds)),
    flattenReady: () => withHost(one => one.flattenReady()),
    flattenInto: layerId => withHost(one => one.flattenInto(layerId)),
    copyInto: (sourceId, targetId) => host()?.copyInto(sourceId, targetId),
    cropSurfaces: (rect, carries) => host()?.cropSurfaces(rect, carries),
    recutSurfaces: (frame, carries) => host()?.recutSurfaces(frame, carries),
    resampleSurfaces: size => host()?.resampleSurfaces(size),
    turn: clockwise => host()?.turnQuarter(clockwise),
    fillMask: (layerId, fill) => host()?.fillMask(layerId, fill),
    applyMask: layerId => host()?.applyMask(layerId),
    invertMask: layerId => void host()?.invertMask(layerId),
  }
}
