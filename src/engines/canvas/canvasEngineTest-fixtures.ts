import { afterEach, beforeEach, onTestFinished, vi } from 'vitest'
import type { Point, Size } from '../core/geometry'
import { layerFixture } from './canvas-fixtures'
import { FALLBACK_COLORS, OVERLAY_TOKENS } from './CanvasEngine'
import type { FaceRegistrar } from './canvasFonts'
import type { CanvasSelection } from './canvasSelection'
import {
  DEFAULT_CANVAS,
  isGroup,
  type CanvasState,
  type DrawnShape,
  type Layer,
  type Rect,
  IDENTITY,
  type Subpath,
  UNLOCKED,
} from './canvasState'
import type { CanvasTool } from './canvasTool'
import type { PaintRefusal } from './paintRule'
import { maskShiftPort, setShapeOutline, type MaskShiftPort } from './commands'
import { REPLACING } from './strokeBlends'
import { DEFAULT_VIEW, type Viewport } from './viewport'

vi.mock('pixi.js/unsafe-eval', () => ({}))
vi.mock('pixi.js/advanced-blend-modes', () => ({}))
// A blend filter of the editor's own, built on Pixi's: the double has no filters to extend.
vi.mock('./hueBlend', () => ({
  // Registered by the real one on load; the double only has to name its mode.
  HueBlend: class {
    readonly blendMode = 'hue'
    readonly blendRequired = true
    destroy(): void {}
  },
}))
vi.mock('pixi.js', async () => {
  const { pixiDouble } = await import('./canvasEnginePixiTest-fixtures')
  return pixiDouble
})
// The double's renderer is no WebGL: the blends the strokes write with are taken as registered,
// unless a case says the page gave no WebGL 2 (`gpu.webGL2`) — what the registration itself
// answers is `strokeBlends.test.ts`'s question.
vi.mock('./strokeBlends', async importOriginal => {
  const { gpu: state } = await import('./canvasEngineState-fixtures')
  return {
    ...(await importOriginal<typeof import('./strokeBlends')>()),
    registerStrokeBlends: () => state.webGL2,
  }
})

// The double's renderer holds no floats: a float picture's surfaces are taken as held unless a
// case says the page holds fewer (`gpu.floats`), its passes' pool asked for by format, and what its
// pixels are poured from and read back as recorded — the light a read hands back is a case's.
vi.mock('./floatSurfaces', async importOriginal => {
  const { gpu: state } = await import('./canvasEngineState-fixtures')
  return {
    ...(await importOriginal<typeof import('./floatSurfaces')>()),
    floatSupport: (_renderer: unknown, format: string) => state.floats.includes(format),
    poolHeld: () => state.pixiPool,
    renderInFormat: (_renderer: unknown, format: string) => void state.floatPools.push(format),
  }
})
vi.mock('./readback', async importOriginal => {
  const { gpu: state } = await import('./canvasEngineState-fixtures')
  return {
    ...(await importOriginal<typeof import('./readback')>()),
    readFloat: (
      _renderer: unknown,
      read: { target: unknown; frame: Frame },
      _pass: unknown,
      format: string,
    ) => {
      const { x, y, width, height } = read.frame
      state.floatReads.push({
        frame: { x, y, width, height },
        texture: !('children' in Object(read.target)),
        format,
      })
      const pixels = new Float32Array(width * height * 4)
      for (let at = 0; at < pixels.length; at += 1)
        pixels[at] = state.floatPixels[at % state.floatPixels.length] ?? 0
      return { width, height, pixels }
    },
  }
})

/**
 * jsdom has no WebGL context, so Pixi is doubled. What is tested here is what the engine
 * *decides* — which surfaces it builds, which gesture a click starts, what it publishes — never
 * what lands on the GPU, which only a real renderer could tell.
 *
 * It exists because the alternative was believed for a while: that this file could not be tested
 * at all. A guard added to `apply` then silently stopped a freshly opened document from ever
 * building a texture, and nothing caught it.
 */
import type { Drawn, Frame, Placed } from './canvasEngineState-fixtures'
import { EXTRACTED, gpu } from './canvasEngineState-fixtures'

const { BLEND_BY_MODE, CanvasEngine } = await import('./CanvasEngine')

function canvasGpu() {
  return gpu
}

function extractedBytes() {
  return EXTRACTED
}

function fallbackColors() {
  return FALLBACK_COLORS
}

function overlayTokens() {
  return OVERLAY_TOKENS
}

type Harness = {
  engine: InstanceType<typeof CanvasEngine>
  host: HTMLElement
  viewports: Viewport[]
  /** Every selection the engine carved out, in the order it published them. */
  selections: CanvasSelection[]
  /** Every caption the hand asked for: a layer to edit, or a box to open a fresh one in. */
  captions: ({ layerId: string } | { at: Point; box: Size | null })[]
  /** Every pull of a caption box's grip: the box it reached, and where its corner now sits. */
  boxes: { layerId: string; box: Size; at: Point }[]
  /** Every shape a drag finished on: where its box starts, and what the layer will hold. */
  shapes: { at: Point; drawn: DrawnShape }[]
  /** Every crop frame told, once a frame each: what the session holds, and what Apply crops to. */
  cropFrames: (Rect | null)[]
  guides: { calls: string[] }
  /** The ids of the patches the engine reported as one finished gesture each. */
  patches: string[]
  /** The ids whose tiles the engine threw away: their history entry can no longer be replayed. */
  dropped: string[]
  /** `translate:<id>:<x>:<y>` and the two ends of the drag, in the order they arrived. */
  layers: string[]
  /** The families the engine asked the page for, in the order it asked. */
  faces: string[]
  /** Every colour the eyedropper handed back, packed as the document stores one. */
  picks: number[]
  /** The colours taken with ⌥ held, for the background. */
  backgroundPicks: number[]
  /** Every picture or face the engine said it could not load. */
  problems: string[]
  /** Every press on the picture refused, and why (`onPressRefused`). */
  pressesRefused: PaintRefusal[]
  /** How many times the engine said the page gave it no WebGL. */
  noWebGL: { count: number }
  /**
   * The ends of each drag of the pen and of the slice tool, and every path or slice made (`new:`)
   * or taken (`select:`), in order. What they write is laid on the engine's stack at once, as the
   * document does: the next press reads the path the last one left.
   */
  vectors: string[]
  /** Every caption the text on path tool asked for. */
  alongs: { pathId: string; subpath: number; offset: number }[]
  /** The stack as the ports last left it — what the engine was handed back. */
  stack: () => CanvasState
  /** How often the engine said the page cannot hold the picture's floats, and why. */
  noFloat: { count: number; reasons: string[] }
}

/**
 * A mounted engine with the brush armed. Explicit since the engine opens on the pointer, which
 * writes nothing: a test that presses to paint has to say which tool it is pressing with, and
 * the ones about another tool arm it themselves. `told` replaces what it tells: the stores' own
 * ports, for a suite that runs the engine under them.
 */
async function mounted(
  state: CanvasState = DEFAULT_CANVAS,
  tool: CanvasTool = 'brush',
  addFace?: FaceRegistrar,
  told: Partial<ConstructorParameters<typeof CanvasEngine>[0]> = {},
): Promise<Harness> {
  const host = document.body.appendChild(document.createElement('div'))
  const viewports: Viewport[] = []
  const selections: CanvasSelection[] = []
  const captions: Harness['captions'] = []
  const boxes: Harness['boxes'] = []
  const shapes: { at: Point; drawn: DrawnShape }[] = []
  const cropFrames: (Rect | null)[] = []
  const calls: string[] = []
  const patches: string[] = []
  const dropped: string[] = []
  const layers: string[] = []
  const faces: string[] = []
  const picks: number[] = []
  const backgroundPicks: number[] = []
  const problems: string[] = []
  const pressesRefused: PaintRefusal[] = []
  const noWebGL = { count: 0 }
  const vectors: string[] = []
  const alongs: Harness['alongs'] = []
  let held = state
  // A drag's own, as the document's port makes one a drag (`pathPort`).
  let drags = 0
  let shiftMask: MaskShiftPort | null = null
  // What the document does with what the ports write: the stack changed, and handed back.
  const laid = (next: CanvasState): void => {
    held = next
    harness.engine.apply(next)
  }
  const upserted = <T extends { id: string }>(list: readonly T[], entry: T): T[] =>
    list.some(one => one.id === entry.id)
      ? list.map(one => (one.id === entry.id ? entry : one))
      : [...list, entry]
  let made = 0
  const noFloat: Harness['noFloat'] = { count: 0, reasons: [] }
  const harness: Harness = {
    engine: new CanvasEngine({
      onPick: ({ color }, background) => (background ? backgroundPicks : picks).push(color),
      onPixels: patchId => patches.push(patchId),
      onPixelsDropped: patchId => dropped.push(patchId),
      onViewport: viewport => viewports.push(viewport),
      onSelection: selection => selections.push(selection),
      decode: decodedPicture,
      onProblem: subject => problems.push(subject),
      onPressRefused: refusal => pressesRefused.push(refusal),
      onNoWebGL: () => {
        noWebGL.count += 1
      },
      onNoFloat: reason => {
        noFloat.count += 1
        noFloat.reasons.push(reason)
      },
      onText: asked => captions.push(asked),
      onTextBox: (layerId, box, at) => boxes.push({ layerId, box, at }),
      onShape: (at, drawn) => shapes.push({ at, drawn }),
      onCropFrame: frame => cropFrames.push(frame),
      onTextAlong: asked => alongs.push(asked),
      onHost: () => undefined,
      paths: {
        create: () => {
          made += 1
          vectors.push(`new:path-${made}`)
          return `path-${made}`
        },
        write: (id, subpaths: readonly Subpath[]) => {
          const path = held.paths.find(one => one.id === id) ?? { id, name: id, subpaths: [] }
          laid({ ...held, paths: upserted(held.paths, { ...path, subpaths: [...subpaths] }) })
        },
        outline: (layerId, subpaths: readonly Subpath[]) => {
          vectors.push(`outline:${layerId}`)
          // Its linked mask moved as the document's port moves it (`maskShifter`).
          shiftMask ??= maskPortTo(harness.engine, `drag-${drags}`)
          laid(setShapeOutline(layerId, subpaths, shiftMask).apply(held))
        },
        beginDrag: () => {
          vectors.push('begin')
          drags += 1
          shiftMask = null
        },
        endDrag: () => vectors.push('end'),
      },
      slices: {
        create: () => {
          made += 1
          vectors.push(`new:slice-${made}`)
          return `slice-${made}`
        },
        write: (id, rect) => {
          const slice = held.slices.find(one => one.id === id) ?? { id, name: id }
          laid({ ...held, slices: upserted(held.slices, { ...slice, ...rect }) })
        },
        select: id => vectors.push(`select:${id}`),
        beginDrag: () => vectors.push('begin'),
        endDrag: () => vectors.push('end'),
      },
      guides: {
        add: (axis, position) => {
          calls.push(`add:${axis}:${Math.round(position)}`)
          return 'guide-1'
        },
        move: (id, position) => calls.push(`move:${id}:${Math.round(position)}`),
        remove: id => calls.push(`remove:${id}`),
        beginDrag: () => calls.push('begin'),
        endDrag: () => calls.push('end'),
      },
      layers: {
        transform: (id, next) =>
          layers.push(
            `transform:${id}:${next.scaleX.toFixed(2)}:${next.scaleY.toFixed(2)}:${next.rotation.toFixed(2)}`,
          ),
        translate: (id, x, y) => layers.push(`translate:${id}:${Math.round(x)}:${Math.round(y)}`),
        beginDrag: () => layers.push('begin'),
        endDrag: () => layers.push('end'),
      },
      addFace: addFace ?? (async family => void faces.push(family)),
      ...told,
    }),
    host,
    viewports,
    selections,
    captions,
    boxes,
    shapes,
    cropFrames,
    guides: { calls },
    patches,
    dropped,
    layers,
    faces,
    picks,
    backgroundPicks,
    problems,
    pressesRefused,
    noWebGL,
    vectors,
    alongs,
    stack: () => held,
    noFloat,
  }
  await finishMount(harness, state, tool)
  return harness
}

async function finishMount(harness: Harness, state: CanvasState, tool: CanvasTool): Promise<void> {
  mountedEngines.push(harness.engine)
  harness.engine.setView(DEFAULT_VIEW)
  harness.engine.setTool(tool)
  harness.engine.apply(state)
  await harness.engine.mount(harness.host)
  await nextFrame()
  harness.engine.setView({ ...VIEW_1_1, snap: false })
  harness.viewports.length = 0
}

/**
 * A picture as the page decodes it: a bitmap of 200 × 100, all a sprite reads of one — its size,
 * and its `close` —, refused as a load is (`refuseLoad`): a file gone, saved bytes that will not
 * decode.
 */
async function bitmapDouble(): Promise<ImageBitmap> {
  if (gpu.refuseLoad) throw new Error('gone')
  return bitmapOf({ width: 200, height: 100 })
}

// `as`: the engine reads a bitmap's size and closes it, all this one has.
const bitmapOf = ({ width, height }: Size): ImageBitmap =>
  ({ width, height, close: () => undefined }) as unknown as ImageBitmap

/**
 * Saved pixels the page decodes only when told: each decode asked waits (`waiting`) until `land`
 * hands every one a bitmap of `size` — what a case asks of pixels on their way, then lets land.
 */
function heldDecodes(size: Size = { width: 200, height: 100 }) {
  const waiting: ((bitmap: ImageBitmap) => void)[] = []
  vi.stubGlobal(
    'createImageBitmap',
    () => new Promise<ImageBitmap>(resolve => waiting.push(resolve)),
  )
  return {
    waiting,
    land: () => {
      for (const resolve of waiting) resolve(bitmapOf(size))
    },
  }
}

/**
 * The port a document hands a shape's outline under a linked mask (`maskShifter`), one per
 * gesture, aimed at `engine` itself: each move a step of its own for the card's budget.
 */
const maskPortTo = (engine: Harness['engine'], gesture = 'drag'): MaskShiftPort =>
  maskShiftPort(gesture, (state, layerId, move) => {
    const release = engine.holdStep()
    try {
      engine.stepTo(state)
      engine.shiftMask(layerId, move)
    } finally {
      release()
    }
  })

/** A layer's picture as the page decodes it (`decode`), recorded. */
function decodedPicture(source: string): Promise<ImageBitmap> {
  gpu.decoded.push(source)
  return bitmapDouble()
}

/** 1:1 and unpanned, so a screen coordinate in a test is a document coordinate. */
const VIEW_1_1 = { ...DEFAULT_VIEW, viewport: { x: 0, y: 0, scale: 1 } }

/** Saved pixels, as they now cross: bytes, never base64 — see `LayerPixels`. */
const SAVED = Uint8Array.from([65, 66, 67])

/** A box, which makes a caption a PARAGRAPH — the kind a drag opens, and the only kind with one. */
const PARAGRAPH: Size = { width: 480, height: 120 }

const nextFrame = (): Promise<void> =>
  new Promise(resolve => requestAnimationFrame(() => resolve()))

/** The crop frame last told, once the frame telling it has passed; null when none is. */
async function toldFrame(cropFrames: readonly (Rect | null)[]): Promise<Rect | null> {
  await nextFrame()
  return cropFrames.at(-1) ?? null
}

/** A picture is loaded without being awaited: nothing is drawn until the queue has drained. */
const flushMicrotasks = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 0))

function press(host: HTMLElement, x: number, y: number, button = 0): void {
  host.dispatchEvent(new PointerEvent('pointerdown', { clientX: x, clientY: y, button }))
}

/** A press with ⌥ held: what sets the clone stamp's source. */
function altPress(host: HTMLElement, x: number, y: number): void {
  host.dispatchEvent(new PointerEvent('pointerdown', { clientX: x, clientY: y, altKey: true }))
}

/** ⌥-click and its release: where the clone stamp and the healing brush copy from. */
function sourceFrom(host: HTMLElement, x = 300, y = 200): void {
  altPress(host, x, y)
  release(x, y)
}

/**
 * The event the browser actually sends for a second click. NOT `pointerdown` with `detail: 2`,
 * which no browser emits — measured in Chromium: `pointerdown` carries `detail: 0` every time,
 * and a test hand-building one asserts a branch the app can never reach.
 */
function doubleClick(host: HTMLElement, x: number, y: number): void {
  host.dispatchEvent(new MouseEvent('dblclick', { clientX: x, clientY: y, detail: 2 }))
}

/**
 * What the overlay put on screen, in order: the rectangles it filled — the grips — the circles
 * it traced — the brush ring — and the corners its dashed outlines pass through. The overlay paints
 * only when its canvas hands out a 2D context, and `testSetup` denies one to the whole renderer,
 * so lending it a recorder for the length of one test is the only outlet this chrome has.
 */
function overlayRecorder(): { fills: number[][]; rings: number[][]; corners: number[][] } {
  const fills: number[][] = []
  const rings: number[][] = []
  const corners: number[][] = []
  const corner = (x: number, y: number): void => {
    corners.push([x, y])
  }
  const ignore = (): void => {}
  const context = {
    save: ignore,
    restore: ignore,
    setTransform: ignore,
    clearRect: ignore,
    beginPath: ignore,
    moveTo: corner,
    lineTo: corner,
    stroke: ignore,
    strokeRect: ignore,
    fillText: ignore,
    measureText: (text: string) => ({ width: text.length * 6 }),
    setLineDash: ignore,
    arc: (x: number, y: number, radius: number): void => {
      rings.push([x, y, radius])
    },
    fillRect: (x: number, y: number, width: number, height: number): void => {
      fills.push([x, y, width, height])
    },
    lineWidth: 1,
    strokeStyle: '',
    fillStyle: '',
    font: '',
    textAlign: 'left',
    textBaseline: 'top',
  }

  const previous = HTMLCanvasElement.prototype.getContext
  // Same cast as `testSetup` makes to deny it: the overloads of `getContext` cannot be
  // satisfied by one function, and the overlay asks for its context in its constructor.
  HTMLCanvasElement.prototype.getContext = (() =>
    context) as unknown as HTMLCanvasElement['getContext']
  onTestFinished(() => {
    HTMLCanvasElement.prototype.getContext = previous
  })

  return { fills, rings, corners }
}

/** How many tree mutations happen from here on, read when the assertion needs it. */
function mutationsCounted(): () => number {
  const before = gpu.mutations
  return () => gpu.mutations - before
}

/** A document made of exactly these layers, the bottom one armed. */
function stacked(layers: Layer[]): CanvasState {
  return { ...DEFAULT_CANVAS, layers, activeLayerId: firstPaintable(layers) }
}

/** One layer whose pixels are padlocked: what every writing tool refuses. */
const padlocked = (): CanvasState =>
  stacked([layerFixture({ locked: { ...UNLOCKED, pixels: true } })])

/** One pixel layer whose transparency is locked, maybe moved; its pixels are texture 0. */
const alphaLocked = (transform = IDENTITY): CanvasState =>
  stacked([layerFixture({ locked: { ...UNLOCKED, alpha: true }, transform })])

/** The id a document opens armed on: a group swallows every stroke, so it is never one. */
function firstPaintable(layers: readonly Layer[]): string | null {
  for (const layer of layers) {
    if (!isGroup(layer)) return layer.id
    const inner = firstPaintable(layer.children)
    if (inner) return inner
  }
  return null
}

/** The container the engine built for a group, found by the label it puts on it. */
function groupContainer(id: string): Placed | undefined {
  return gpu.containers.find(container => container.label === id)
}

/** A harness whose page refuses every face, which is what a missing or unreadable file is. */
function mountedWithoutFace(): Promise<Harness> {
  return mounted(DEFAULT_CANVAS, 'brush', () => Promise.reject(new Error('no such file')))
}

/**
 * Every engine a test mounted. They listen on `window` for `pointerup` and `keydown`, so one left
 * alive answers the next test's keys as well: a crop frame placed here and never applied was
 * being cropped by the ⏎ of the test after it.
 */
const mountedEngines: InstanceType<typeof CanvasEngine>[] = []

afterEach(() => {
  for (const engine of mountedEngines) engine.dispose()
  mountedEngines.length = 0
})

beforeEach(() => {
  // Saved pixels, decoded by the page (`loadPixelsInto`): jsdom has no `createImageBitmap`.
  vi.stubGlobal('createImageBitmap', bitmapDouble)
  gpu.renders = 0
  gpu.screen = []
  gpu.masked = 0
  gpu.tones = []
  gpu.buffers = []
  gpu.texturesCreated = 0
  gpu.texturesDestroyed = 0
  gpu.filtersDestroyed = 0
  gpu.shadersDestroyed = 0
  gpu.mutations = 0
  gpu.init = {}
  gpu.sprites = []
  gpu.containers = []
  gpu.painted = []
  gpu.passes = []
  gpu.stamps = []
  gpu.fills = []
  gpu.polygons = []
  gpu.cuts = 0
  gpu.strokes = []
  gpu.gradients = []
  gpu.decoded = []
  gpu.extracted = []
  gpu.refuseCompile = false
  gpu.sampled = []
  gpu.pixels = [0, 0, 0, 0]
  gpu.rendererType = undefined
  gpu.reads = 0
  gpu.resizes = 0
  gpu.textures = []
  gpu.drawing = null
  gpu.webGL2 = true
  gpu.floats = ['rgba16float', 'rgba32float']
  gpu.pixiPool = true
  gpu.floatPools = []
  gpu.floatUploads = []
  gpu.byteUploads = []
  gpu.floatReads = []
  gpu.floatPixels = [0, 0, 0, 1]
})

function silentOptions(): ConstructorParameters<typeof CanvasEngine>[0] {
  const nothing = (): void => undefined
  return {
    addFace: () => Promise.resolve(),
    onPick: nothing,
    onPixels: nothing,
    onPixelsDropped: nothing,
    onViewport: nothing,
    onSelection: nothing,
    decode: decodedPicture,
    onProblem: nothing,
    onPressRefused: nothing,
    onNoWebGL: nothing,
    onNoFloat: nothing,
    onCropFrame: nothing,
    onHost: nothing,
    onText: nothing,
    onTextBox: nothing,
    onShape: nothing,
    onTextAlong: nothing,
    guides: { add: () => '', move: nothing, remove: nothing, beginDrag: nothing, endDrag: nothing },
    layers: { translate: nothing, transform: nothing, beginDrag: nothing, endDrag: nothing },
    paths: {
      create: () => '',
      write: nothing,
      outline: nothing,
      beginDrag: nothing,
      endDrag: nothing,
    },
    slices: {
      create: () => '',
      write: nothing,
      select: nothing,
      beginDrag: nothing,
      endDrag: nothing,
    },
  }
}

function drag(host: HTMLElement, x: number, y: number, shiftKey = false): void {
  host.dispatchEvent(new PointerEvent('pointermove', { clientX: x, clientY: y, shiftKey }))
}

function release(x = 400, y = 400): void {
  window.dispatchEvent(new PointerEvent('pointerup', { clientX: x, clientY: y }))
}

/** A press let go where it landed: one dab. */
function dabBy(host: HTMLElement, x: number, y: number): void {
  press(host, x, y)
  release(x, y)
}

/** A stroke by hand from one point to another, released there. */
function strokeBy(host: HTMLElement, from: [number, number], to: [number, number]): void {
  press(host, ...from)
  drag(host, ...to)
  release(...to)
}

/**
 * The textures built from here on — a stroke's coverage, the tip it stamps, what it reads into,
 * the undo's photographs — and the nodes and passes, counted from here too.
 */
function texturesFromHere(): (typeof gpu)['textures'] {
  gpu.textures = []
  gpu.sprites = []
  gpu.containers = []
  gpu.painted = []
  gpu.passes = []
  return gpu.textures
}

/** Whether `sprite` draws the texture built `id`-th: a surface's carries its id. */
function drawsTexture(sprite: Placed, id: number): boolean {
  const texture = sprite.texture
  return typeof texture === 'object' && texture !== null && 'id' in texture && texture.id === id
}

/** The node of a pass reading the surface built `id`-th: the sprite its reader holds first. */
const readerIn = (pass: Pass, id: number): Drawn | undefined =>
  pass.drawn.find(node => drawsTexture(node.node, id))

/**
 * Every region a stroke read from the surface built `id`-th, in order, and the texture it read it
 * into: the reader draws the surface moved so the region lands at that texture's corner.
 */
const regionsRead = (id: number) =>
  gpu.passes.flatMap(pass => {
    const reader = readerIn(pass, id)
    return reader ? [{ into: pass.target, x: -reader.x, y: -reader.y }] : []
  })

type Pass = (typeof gpu)['passes'][number]

/**
 * The textures a stroke piled its dabs into — its coverage — hard or soft: a pass that drew in
 * `max`, the stamp's discs or the tip's sprites.
 */
const piledInto = (): Set<number> =>
  new Set(
    gpu.passes
      .filter(pass =>
        pass.drawn.some(node => [node, ...node.inner].some(one => one.blendMode === 'max')),
      )
      .map(pass => pass.target),
  )

/** The part of the surface built `id`-th a pass copies, when it copies one: an undo's tile. */
function tileCopied(pass: Pass, id: number): Frame | null {
  // `as`: the double's sprites keep what they draw — a view, cut from a source carrying its id.
  const texture = pass.container.texture as { source?: { id?: number }; frame?: Frame } | undefined
  return texture?.source?.id === id && texture.frame ? texture.frame : null
}

/** The tiles of the surface built `id`-th that the undo photographed before they were written. */
const tilesRecorded = (id = 0) =>
  gpu.passes.flatMap(pass => {
    const tile = tileCopied(pass, id)
    return tile ? [tile] : []
  })

/** The textures the undo photographed the tiles of the surface built `id`-th into. */
const photographsOf = (id = 0): Set<number> =>
  new Set(gpu.passes.filter(pass => tileCopied(pass, id)).map(pass => pass.target))

/** The box `nodes` lay, each where it stands over the part of its texture it frames. */
function boxOf(nodes: readonly Drawn[]): Frame {
  const left = Math.min(...nodes.map(node => node.x))
  const top = Math.min(...nodes.map(node => node.y))
  const right = Math.max(...nodes.map(node => node.x + (node.frame?.width ?? 0)))
  const bottom = Math.max(...nodes.map(node => node.y + (node.frame?.height ?? 0)))
  return { x: left, y: top, width: right - left, height: bottom - top }
}

/** Whether a pass lays `node` back as the undo photographed it: in its place, never over it. */
const laysBack = (node: Drawn, photographs: ReadonlySet<number>): boolean =>
  node.blendMode === REPLACING && node.shows !== null && photographs.has(node.shows)

/**
 * Every pass that laid a stroke over the surface built `id`-th: the region it laid back, the nodes
 * that laid there what the undo photographed at the press — in place of what was there — and what
 * it laid over them: the coverage inked, or the clone stamp's copy.
 */
function strokesLaid(id = 0) {
  const photographs = photographsOf(id)
  return gpu.passes.flatMap(pass => {
    if (pass.target !== id) return []
    const back = pass.drawn.filter(node => laysBack(node, photographs))
    if (back.length === 0) return []
    return [{ region: boxOf(back), back, laid: pass.drawn.filter(node => !back.includes(node)) }]
  })
}

/** Where a drawn sprite's texture has its middle: a stamped tip's centre, where the dab lay. */
function centreOf(node: Drawn): { x: number; y: number } {
  // `as`: the double's textures carry their size, as Pixi's do.
  const texture = node.node.texture as { width?: number; height?: number } | null | undefined
  return { x: node.x + (texture?.width ?? 0) / 2, y: node.y + (texture?.height ?? 0) / 2 }
}

/**
 * The dabs each pass piled into a stroke's coverage in `max`, in order — where each stamped tip's
 * centre lay, its texture's middle, in the surface's pixels (the document's, on a layer drawn 1:1),
 * and the alpha the first was stamped at — and the texture each pass piled into. The stamps sit in
 * their layer, itself in what cuts them to the selection when there is one; a pass drawing them
 * through a filter is the clone stamp's footprint, never a pile.
 */
const dabsPiled = () =>
  gpu.passes.flatMap(pass => {
    const [first] = pass.drawn
    if (!first || first.filters.length > 0) return []
    const sprites = [first, ...first.inner]
      .flatMap(node => node.inner)
      .filter(node => node.blendMode === 'max')
    const [one] = sprites
    if (!one) return []
    return [{ into: pass.target, centres: sprites.map(centreOf), alpha: one.alpha }]
  })

/**
 * The node of a pass that reworks what a blur or a sharpen read: the one drawn through passes —
 * drawn itself, or inside what cuts it to the selection.
 */
const reworkedIn = (pass: Pass) =>
  [...pass.drawn, ...(pass.drawn[0]?.inner ?? [])].find(node => node.filters.length > 0)?.node

/**
 * How a write laid its colour: the blend of what a stroke laid over its press, of the last pass a
 * blur or a sharpen drew through — a filtered sprite is laid in that one's — or of the sheet a
 * fill or a gradient drew.
 */
function blendOf(pass: Pass): string | undefined {
  const [first] = pass.drawn
  if (first?.blendMode === REPLACING) return pass.drawn.at(-1)?.blendMode
  const reworked = reworkedIn(pass)
  // `as`: the double's filters are the plain objects `Filter.from` built, holding their blend.
  if (reworked) return (reworked.filters.at(-1) as { blendMode?: string }).blendMode
  return first?.blendMode
}

/** The passes that wrote on the surface built `id`-th, from the last `texturesFromHere`. */
const writesOf = (id = 0) => gpu.passes.filter(pass => pass.target === id)

/** The blend of every write on the surface built `id`-th, in order. */
const blendsWritten = (id = 0) => writesOf(id).map(blendOf)

/** The sprite a blur or a sharpen draws what it read through its passes with. */
const reworkShown = (): Placed | undefined => gpu.sprites.find(sprite => sprite.filters.length > 0)

/** The order the surface built `id`-th was read from (`read`) and written to (`write`) in. */
const readsAndWrites = (id = 0) =>
  gpu.passes.flatMap(pass => {
    if (readerIn(pass, id)) return ['read']
    return pass.target === id ? ['write'] : []
  })

const cursorOn = (host: HTMLElement): string => {
  // Found by what it is, not by where it sits: the overlay marks itself unclickable, so the
  // other canvas is Pixi's. Taking the first would ride on the order `mount` happens to append
  // them in, and every assertion of an *absent* cursor would pass on the wrong element.
  const canvases = [...host.querySelectorAll('canvas')]
  const pixi = canvases.filter(canvas => canvas.style.pointerEvents !== 'none')
  const only = pixi.length === 1 ? pixi[0] : undefined
  return only ? only.style.cursor : `expected one paintable canvas, found ${pixi.length}`
}

/**
 * What a read back of a surface of `size` hands back from now on: transparent but over `shown`,
 * rects in its own pixels — where a layer's box is read off its pixels (`frameOf`).
 */
function readsShowing(size: Size, shown: readonly Rect[]): void {
  const alpha = new Uint8ClampedArray(size.width * size.height * 4)
  for (const { x, y, width, height } of shown)
    for (let row = y; row < y + height; row += 1)
      alpha.fill(255, (row * size.width + x) * 4, (row * size.width + x + width) * 4)
  gpu.pixels = [...alpha]
}

export type { FilterPass } from './canvasEnginePixiTest-fixtures'
export { boundAt, uniformsOf, WHITE_SOURCE } from './canvasEnginePixiTest-fixtures'

export {
  alphaLocked,
  altPress,
  BLEND_BY_MODE,
  blendsWritten,
  CanvasEngine,
  canvasGpu,
  centreOf,
  cursorOn,
  dabBy,
  dabsPiled,
  doubleClick,
  drag,
  drawsTexture,
  extractedBytes,
  fallbackColors,
  flushMicrotasks,
  groupContainer,
  heldDecodes,
  maskPortTo,
  mounted,
  mountedWithoutFace,
  mutationsCounted,
  nextFrame,
  overlayRecorder,
  overlayTokens,
  padlocked,
  PARAGRAPH,
  photographsOf,
  piledInto,
  press,
  readsAndWrites,
  readsShowing,
  regionsRead,
  release,
  reworkedIn,
  reworkShown,
  SAVED,
  silentOptions,
  sourceFrom,
  stacked,
  strokeBy,
  strokesLaid,
  texturesFromHere,
  tilesRecorded,
  toldFrame,
  VIEW_1_1,
  writesOf,
}
export type { Placed }
