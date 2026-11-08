import type { StructurePort } from '@/engines/canvas/commandsSurfaces'
import { forgetCanvasStep } from '@/stores/canvases'
import { canvasHost } from './canvasHosts'

/**
 * The engine's half of a structural edit of one picture — a merge, a flatten, a duplicate, a crop
 * (`commandsSurfaces.ts`). `path` is read at each call, as every port of a picture reads it: its
 * file can move under its engine. With no engine (the picture not open yet), the stack alone
 * moves and nothing is kept.
 */
export function structurePort(path: () => string): StructurePort {
  const host = () => canvasHost(path())
  return {
    keep: (layerIds, owner) => host()?.keepSurfaces(layerIds, owner) ?? null,
    restore: token => host()?.restoreSurfaces(token) ?? false,
    // Deferred: answered from inside the store's own apply, as a lost stroke is (`pixelPort`).
    lost: commandId => queueMicrotask(() => forgetCanvasStep(path(), commandId)),
    mergeInto: (belowId, aboveId) => host()?.mergeInto(belowId, aboveId),
    flattenInto: layerId => host()?.flattenInto(layerId),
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
