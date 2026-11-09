/**
 * The filters of the image editor's Filter menu as the engine runs them: each with every setting it
 * reads already resolved — the editor fills in what a call leaves out (`filterSettings.ts`). Apart
 * from Pixi, so the actions, the menus and Details read them without pulling the passes in.
 *
 * Lengths are document pixels, amounts per cent (100 is one), angles degrees counter-clockwise from
 * the right, a threshold levels of 255, colours packed `0xRRGGBB`.
 */

export type PictureFilterId =
  | 'gaussianBlur'
  | 'motionBlur'
  | 'boxBlur'
  | 'unsharpMask'
  | 'sharpen'
  | 'addNoise'
  | 'median'
  | 'mosaic'
  | 'emboss'
  | 'findEdges'
  | 'highPass'
  | 'offset'
  | 'clouds'
  | 'normalMap'

/** In the order the Filter menu lists them, family by family. */
export const PICTURE_FILTERS: readonly PictureFilterId[] = [
  'normalMap',
  'gaussianBlur',
  'motionBlur',
  'boxBlur',
  'addNoise',
  'median',
  'mosaic',
  'clouds',
  'unsharpMask',
  'sharpen',
  'emboss',
  'findEdges',
  'highPass',
  'offset',
]

/**
 * Whether a filter reads the layer's colours as height — the normal map: never on a mask, whose
 * greys hold none. The one rule the engine and the menus refuse it by.
 */
export const readsHeight = (filter: PictureFilterId): boolean => filter === 'normalMap'

/** How Add noise spreads its changes: evenly, or as a bell — most pixels changed a little. */
export type NoiseDistribution = 'uniform' | 'gaussian'

export const NOISE_DISTRIBUTIONS: readonly NoiseDistribution[] = ['uniform', 'gaussian']

/** What Offset brings in at the edges it uncovers: what left the other side, the edge, or nothing. */
export type OffsetEdges = 'wrap' | 'repeat' | 'transparent'

export const OFFSET_EDGES: readonly OffsetEdges[] = ['wrap', 'repeat', 'transparent']

export type PictureFilter =
  | { filter: 'gaussianBlur'; radius: number }
  | { filter: 'motionBlur'; angle: number; distance: number }
  | { filter: 'boxBlur'; radius: number }
  | { filter: 'unsharpMask'; amount: number; radius: number; threshold: number }
  | { filter: 'sharpen' }
  | {
      filter: 'addNoise'
      amount: number
      distribution: NoiseDistribution
      monochromatic: boolean
      seed: number
    }
  | { filter: 'median'; radius: number }
  | { filter: 'mosaic'; cell: number }
  | { filter: 'emboss'; angle: number; height: number; amount: number }
  | { filter: 'findEdges' }
  | { filter: 'highPass'; radius: number }
  | { filter: 'offset'; horizontal: number; vertical: number; edges: OffsetEdges }
  | { filter: 'clouds'; seed: number; foreground: number; background: number }
  | { filter: 'normalMap'; strength: number; blur: number; invert: boolean; wrap: boolean }
