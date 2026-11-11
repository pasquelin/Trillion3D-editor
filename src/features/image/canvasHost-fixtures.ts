import { encodePng } from '@shared/domain/png'
import type { CanvasHost } from './canvasHosts'

/** A picture of `width` × `height`, as a PNG's bytes, every pixel `red`. */
export function picture(width: number, height: number, red = 255): Uint8Array<ArrayBuffer> {
  const pixels = new Uint8ClampedArray(width * height * 4)
  for (let at = 0; at < pixels.length; at += 4) pixels.set([red, 0, 0, 255], at)
  return new Uint8Array(encodePng({ width, height, pixels }))
}

/**
 * A PNG whose header says `width` × `height` over a single pixel: what reads a size off a header
 * alone (`pictureSizeOf`) takes it at its word, with none of a picture that large to encode.
 */
export function pictureHeader(width: number, height: number): Uint8Array<ArrayBuffer> {
  const bytes = picture(1, 1)
  const view = new DataView(bytes.buffer)
  view.setUint32(16, width)
  view.setUint32(20, height)
  return bytes
}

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
    flatten: async (...args) => (calls.push({ name: 'flatten', args }), new Uint8Array(0)),
    pixelSnapshots: async () => [],
    restorePixels: note('restorePixels', true),
    strokeAlong: note('strokeAlong', null),
    cloneAlong: note('cloneAlong', null),
    healAlong: note('healAlong', null),
    spotHealAlong: note('spotHealAlong', null),
    retouchAlong: note('retouchAlong', null),
    handsFree: async () => true,
    keepSurfaces: note('keepSurfaces', 'kept'),
    restoreSurfaces: note('restoreSurfaces', true),
    holdsSurfaces: () => true,
    holdStep: () => () => undefined,
    releaseSteps: note('releaseSteps', undefined),
    stepTo: () => undefined,
    mergeReady: () => null,
    mergeInto: note('mergeInto', null),
    flattenReady: () => null,
    flattenInto: note('flattenInto', null),
    copyInto: note('copyInto', undefined),
    dropPictures: note('dropPictures', undefined),
    cropSurfaces: note('cropSurfaces', undefined),
    recutSurfaces: note('recutSurfaces', undefined),
    resampleSurfaces: note('resampleSurfaces', undefined),
    shiftMask: note('shiftMask', undefined),
    holdsMask: () => true,
    turnQuarter: note('turnQuarter', undefined),
    pickAt: note('pickAt', { color: 0xff8000, light: null }),
    lightPicture: () => null,
    flattenFloat: async () => null,
    fillLayer: note('fillLayer', null),
    gradientLayer: note('gradientLayer', null),
    filterLayer: note('filterLayer', null),
    previewFilter: note('previewFilter', null),
    endFilterPreview: note('endFilterPreview', undefined),
    wandRegion: note('wandRegion', null),
    grownRegion: note('grownRegion', null),
    quickRegion: note('quickRegion', null),
    fillMask: note('fillMask', undefined),
    applyMask: note('applyMask', undefined),
    invertMask: note('invertMask', true),
    layerPictures: () => [],
    layerPicture: layerId => ({
      layerId,
      left: 0,
      top: 0,
      image: { width: 0, height: 0, pixels: new Uint8ClampedArray(0) },
      styled: false,
    }),
    flattenedPixels: () => ({ width: 1, height: 1, pixels: new Uint8ClampedArray(4) }),
    gradesPixels: () => true,
    flattenRegion: async (...args: unknown[]) => {
      calls.push({ name: 'flattenRegion', args })
      return Uint8Array.from([137, 80, 78, 71])
    },
    fillPath: note('fillPath', null),
    strokeRuns: note('strokeRuns', null),
    endPenPath: note('endPenPath', false),
    penDrawing: note('penDrawing', false),
    penSelection: note('penSelection', null),
    ...over,
  }
}
