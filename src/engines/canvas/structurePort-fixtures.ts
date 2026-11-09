import type { StructurePort } from './commandsSurfaces'

/**
 * A structural port whose engine does nothing, keeps nothing and refuses nothing: a case spreads
 * it and overrides what it watches, so a member added to the port breaks one place.
 */
export function inertPort(): StructurePort {
  const nothing = (): void => undefined
  return {
    sync: nothing,
    keep: () => null,
    restore: () => true,
    holds: () => true,
    hold: () => nothing,
    release: nothing,
    dropPictures: nothing,
    gradesPixels: () => true,
    mergeReady: () => null,
    mergeInto: () => null,
    flattenReady: () => null,
    flattenInto: () => null,
    copyInto: nothing,
    cropSurfaces: nothing,
    recutSurfaces: nothing,
    resampleSurfaces: nothing,
    turn: nothing,
    fillMask: nothing,
    applyMask: nothing,
    invertMask: nothing,
  }
}
