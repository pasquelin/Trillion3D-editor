import type { Rect } from './canvasState'

type Pair = { x: number; y: number }

/** A node of the built tree, seen through what the engine is allowed to write on it. */
type Placed = {
  readonly children: Placed[]
  parent: Placed | null
  position: Pair
  scale: Pair
  pivot: Pair
  skew: Pair
  rotation: number
  visible: boolean
  renderable: boolean
  alpha: number
  blendMode: string
  label: string
  filters: object[]
  mask: object | null
  maskChannel: string
  size: { width: number; height: number } | null
  destroyed: boolean
  matrix: { a: number; b: number; c: number; d: number; tx: number; ty: number } | null
  /** A sprite's texture; absent on any other container. */
  texture?: unknown
}

type Frame = { x: number; y: number; width: number; height: number }

/**
 * A node as a pass drew it, captured then: where it stood, which texture it showed (its own id, or
 * that of the texture it is a view of), the part a view frames, the rectangles a sheet traced, and
 * how it was laid — its alpha, its blend, a sprite's tint.
 */
type Drawn = {
  node: Placed
  x: number
  y: number
  shows: number | null
  frame: Frame | null
  rects: Frame[]
  alpha: number
  /** Whether it was drawn at all: Pixi passes over a node that is not visible, and its children. */
  visible: boolean
  blendMode: string
  tint: number | null
  /** The passes it was drawn through, as they were hung then. */
  filters: object[]
  /** The node that cut it then, if one did. */
  mask: object | null
  /** Its children, as they were drawn then: the nodes are reused, and changed, by the next pass. */
  inner: Drawn[]
}

/**
 * A texture the double built: its size, whether it was let go — and its source, carrying its id,
 * whose style counts its updates.
 */
type BuiltTexture = {
  id: number
  width: number
  height: number
  destroyed: boolean
  source: {
    id: number
    /** The format it was asked in: bytes unless a float picture's surface, or one carried from it. */
    format: string
    scaleMode: string
    style: { updates: number; update: () => void }
  }
  destroy: () => void
}

/** What the faked renderer hands back from an extraction: bytes, as the real one now does. */
const EXTRACTED = Uint8Array.from([137, 80, 78, 71])

const gpu: {
  renders: number
  /** How many passes were cut to a mask — what tells a paragraph's words from a point caption's. */
  masked: number
  /** Every tone table an adjustment pass uploaded, in order. */
  tones: Uint8Array[]
  /** Every picture of bytes a texture was built from, in order, and how its alpha was taken. */
  buffers: { resource: Uint8Array; alphaMode: string | null }[]
  texturesCreated: number
  texturesDestroyed: number
  /** How many grading filters were let go — each holds shaders, and a tone table its texture. */
  filtersDestroyed: number
  /** How many style passes' shaders were let go. */
  shadersDestroyed: number
  /** Every attach and detach: the cost a restack pays, and the one a repaint must not. */
  mutations: number
  /** What the engine asked the renderer for, so the options it depends on can be asserted. */
  init: Record<string, unknown>
  /** Every sprite built, in the order they were built: one per paintable layer. */
  sprites: Placed[]
  /** Every container built, groups included — they are found back by their label. */
  containers: Placed[]
  /** The id of every texture a render was aimed at: which surface a stroke actually wrote to. */
  painted: number[]
  /**
   * Every render aimed at a texture: the texture, the root drawn, where it stood and what it held
   * at that moment, and whether the texture was cleared first.
   */
  passes: {
    target: number
    container: Placed
    at: Pair
    children: Placed[]
    drawn: Drawn[]
    clear: boolean
    /** A style pass's shader: its fragment, and its uniforms and textures as they stood then. */
    shader: { fragment: string; resources: Record<string, unknown> } | null
  }[]
  /** Every rectangle a sheet drew, in order — the box a fill or a mask was laid over. */
  stamps: Rect[]
  /** Every style a sheet was filled with, in order — the gradient a sheet carried, its alpha. */
  fills: unknown[]
  /** Every polygon a sheet laid whole, in order — a path shape's regions and its outline. */
  polygons: { x: number; y: number }[][]
  /** How many holes were cut out of what a sheet filled last. */
  cuts: number
  /** Every style a sheet was stroked with, in order. */
  strokes: unknown[]
  /** Every gradient built, with what it was asked for and whether it was let go after. */
  gradients: { options: Record<string, unknown>; destroyed: boolean }[]
  /** What the engine asked the asset loader for, so the parser it forces can be asserted. */
  loaded: { src: string; parser?: string }[]
  /** The pictures a layer's `source` names that the engine asked the page to decode (`decode`). */
  decoded: string[]
  /** Set by the tests that need a load or a decode to fail: an asset whose file is gone. */
  refuseLoad: boolean
  /** Every URL the loader was told to forget — a blob URL held for the session is a leak. */
  unloaded: string[]
  /** Set by the cases that need an extraction to fail: a canvas that hands back no blob. */
  refuseEncode: boolean
  /** Set by the cases that need a shader not to compile: every program then fails to link. */
  refuseCompile: boolean
  /** Every extraction, so what a snapshot framed and at what scale can be asserted. */
  extracted: { frame?: unknown; resolution?: number }[]
  /** Every frame the eyedropper read, so what it sampled — and how much of it — can be asserted. */
  sampled: { x: number; y: number; width: number; height: number }[]
  /** What the renderer hands back, so a test can name the colour standing under the pointer. */
  pixels: number[]
  /**
   * What the renderer says it is: by default nothing, its reads taken as already straight, as
   * WebGPU's are; `RendererType.WEBGL` where a case needs the card's copies to leave for the page.
   */
  rendererType: number | undefined
  /** How many times pixels were read off the card whole — a frame's reads are `sampled`. */
  reads: number
  /** Every time the drawing buffer was asked to take its host's box. */
  resizes: number
  /** What reached the screen, in order: a `clear` of it, a `frame` of the stage drawn on it. */
  screen: ('clear' | 'frame')[]
  /** Every texture built, with the sampling the engine wrote on it and whether it pushed it. */
  textures: BuiltTexture[]
  /**
   * Run at every render — told the texture it renders into — and extraction: what a case reads
   * the tree through as it is drawn, or how it makes a pass fail.
   */
  drawing: ((target?: number) => void) | null
  /** Whether the page gave WebGL 2 — the blends the strokes write with registered. */
  webGL2: boolean
  /** The float formats the page holds a picture's surfaces in (`floatSupport`): both, or fewer. */
  floats: string[]
  /** Whether Pixi's pool is still the one a float picture's passes are kept apart in (`poolHeld`). */
  pixiPool: boolean
  /** Every renderer made to draw its passes in floats (`renderInFormat`), by the format asked. */
  floatPools: string[]
  /** Every texture made of floats (`textureOfPixels`) — a float picture poured: its size, its pixels. */
  floatUploads: { width: number; height: number; pixels: Float32Array }[]
  /**
   * Every texture made of straight bytes (`textureOfPixels`) — a float picture poured into a
   * surface of bytes, in sRGB; a gradient's cells.
   */
  byteUploads: { width: number; height: number; pixels: Uint8Array | Uint8ClampedArray }[]
  /**
   * Every float read (`readFloat`): its frame, whether it drew a texture or a container, and the
   * format it drew in.
   */
  floatReads: { frame: Frame; texture: boolean; format: string }[]
  /** What a float read hands back, pixel after pixel, straight RGBA: a case names the light. */
  floatPixels: number[]
} = {
  renders: 0,
  screen: [],
  masked: 0,
  tones: [],
  buffers: [],
  texturesCreated: 0,
  texturesDestroyed: 0,
  filtersDestroyed: 0,
  shadersDestroyed: 0,
  mutations: 0,
  init: {},
  sprites: [],
  containers: [],
  painted: [],
  passes: [],
  stamps: [],
  fills: [],
  polygons: [],
  cuts: 0,
  strokes: [],
  gradients: [],
  loaded: [],
  decoded: [],
  refuseLoad: false,
  unloaded: [],
  refuseEncode: false,
  refuseCompile: false,
  extracted: [],
  sampled: [],
  pixels: [0, 0, 0, 0],
  rendererType: undefined,
  reads: 0,
  resizes: 0,
  textures: [],
  drawing: null,
  webGL2: true,
  floats: ['rgba16float', 'rgba32float'],
  pixiPool: true,
  floatPools: [],
  floatUploads: [],
  byteUploads: [],
  floatReads: [],
  floatPixels: [0, 0, 0, 1],
}

export { EXTRACTED, gpu }
export type { BuiltTexture, Drawn, Frame, Placed }
