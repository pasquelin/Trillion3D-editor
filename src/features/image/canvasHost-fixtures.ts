import type { CanvasHost } from './canvasHosts'

/**
 * An engine double for the suites: jsdom has no WebGL, so the image actions are tested against
 * what they ask of the engine. Every call is recorded; what a case cares about is laid over.
 */
export type HostCalls = { name: string; args: unknown[] }[]

export function fakeCanvasHost(calls: HostCalls = [], over: Partial<CanvasHost> = {}): CanvasHost {
  const note =
    <T>(name: string, answer: T) =>
    (...args: unknown[]): T => {
      calls.push({ name, args })
      return answer
    }
  return {
    flatten: async () => new Uint8Array(0),
    pixelSnapshots: async () => [],
    restorePixels: note('restorePixels', true),
    strokeAlong: note('strokeAlong', null),
    cloneAlong: note('cloneAlong', null),
    retouchAlong: note('retouchAlong', null),
    handsFree: async () => true,
    keepSurfaces: note('keepSurfaces', 'kept'),
    restoreSurfaces: note('restoreSurfaces', true),
    releaseSteps: note('releaseSteps', undefined),
    mergeInto: note('mergeInto', undefined),
    flattenInto: note('flattenInto', undefined),
    copyInto: note('copyInto', undefined),
    cropSurfaces: note('cropSurfaces', undefined),
    recutSurfaces: note('recutSurfaces', undefined),
    resampleSurfaces: note('resampleSurfaces', undefined),
    turnQuarter: note('turnQuarter', undefined),
    colorAt: note('colorAt', 0xff8000),
    fillLayer: note('fillLayer', null),
    gradientLayer: note('gradientLayer', null),
    wandRegion: note('wandRegion', null),
    fillMask: note('fillMask', undefined),
    applyMask: note('applyMask', undefined),
    invertMask: note('invertMask', true),
    layerPictures: () => [],
    flattenedPixels: () => ({ width: 1, height: 1, pixels: new Uint8ClampedArray(4) }),
    flattenRegion: async (...args: unknown[]) => {
      calls.push({ name: 'flattenRegion', args })
      return Uint8Array.from([137, 80, 78, 71])
    },
    fillPath: note('fillPath', null),
    strokeRuns: note('strokeRuns', null),
    endPenPath: note('endPenPath', false),
    ...over,
  }
}
