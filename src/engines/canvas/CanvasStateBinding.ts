import {
  type Application,
  Container,
  type Filter,
  Graphics,
  type ICanvas,
  Matrix,
  type Renderer,
} from 'pixi.js'
import { type CanvasState, type Rect, type ShapeKind, WHITE } from './canvasState'
import { type CanvasSelection, type SelectionShape } from './canvasSelection'
import { type SelectionMode } from './selectionOps'
import { DEFAULT_WAND, type WandOptions } from './wand'
import { DEFAULT_GRADIENT, type GradientStyle } from './gradient'
import { DEFAULT_STRENGTH } from './retouch'
import { gaussianPasses } from './gaussian'
import { type Corners, type HandleHit } from './handles'
import type { OverlayColors, OverlayScene } from './CanvasOverlay'
import { CanvasOverlay } from './CanvasOverlay'
import { type PixelPatches } from './PixelPatches'
import { type LayerStyler } from './layerStyler'
import { type ShapeGeometry } from './shapeGeometry'
import { type AnchorRef, type PathHit } from './vectorPath'
import type { Point, Size } from '../core/geometry'
import { DEFAULT_BRUSH, type BrushSettings } from './brush'
import type { CanvasTool } from './canvasTool'
import { DEFAULT_VIEW, type CanvasView, type Viewport } from './viewport'
import type {
  AwaitingPixels,
  CanvasEngineOptions,
  HeldPicture,
  IncomingBytes,
  LayerSurface,
  PaintSurface,
  AdjustPass,
} from './canvasEngineSupport1'
import { NO_GESTURE, FALLBACK_COLORS, FALLBACK_RULER_FONT } from './canvasEngineSupport2'
import type { ClipProxy, Gesture, Stroke, Tip, Working } from './canvasEngineSupport2'
import { footprinting } from './footprint'
import { TILE_SPARE_BYTES } from './strokeBuffer'
import { TextureSpares } from './textureSpares'
import {
  readFloat,
  straightCanvas,
  straighteningPass,
  straightPixels,
  type FloatRead,
  type ReadOptions,
} from './readback'
import { linearPass, type InkPart, type KeptInk } from './inkFilter'
import type { RgbaImage } from '@shared/domain/png'
import { isFloatFormat, surfaceFormatOf, type SurfaceFormat } from './surfaceFormat'
import type { ViewTransform } from './viewTransform'

export abstract class CanvasStateBinding {
  protected abstract scene(): OverlayScene | null

  protected app: Application | null = null

  protected host: HTMLElement | null = null

  protected readonly world = new Container()

  /**
   * What the screen sees of the world: the picture's own rectangle. Content past an edge stays in
   * its layer — it can be moved back in — but is drawn nowhere, as in every image editor. Held
   * on a parent of the world rather than on the world: a flatten renders the world itself, which
   * a picture-sized texture already cuts, and must not carry a mask placed for the screen.
   */
  protected readonly screenClip = new Container()

  /** The rectangle of that clip, in the stage's space: it follows the world's placement. */
  protected readonly frameMask = new Graphics()

  protected readonly surfaces = new Map<string, LayerSurface>()

  /**
   * Each surface's version, bumped wherever its pixels are written (`wrote`): the thumbnails and
   * a save redo only what changed since they last looked — renaming a layer or dragging a guide
   * writes none, and ⌘S no longer encodes every layer of a picture where one was painted.
   */
  protected readonly versions = new Map<string, number>()

  /** The last version handed out, across every surface. */
  protected writes = 0

  /**
   * Surfaces of layers that left the stack, held in case they come back. Merging, flattening and
   * removing a layer are all undoable, and the tree an undo restores says nothing about pixels:
   * destroyed here, a layer came back holding its fill and nothing that had been painted on it.
   *
   * Oldest let go first, in the card's one budget for an undo (`cardBudget.ts`): the alternative is
   * holding every departed texture for the session. Each with when it was held, among the steps of
   * every picture (`stepOrder`).
   */
  protected readonly departed = new Map<string, { surface: LayerSurface; order: number }>()

  /** The pointer this panel holds for the length of a gesture — see `capture`. */
  protected captured: number | null = null

  /** The viewport the world was last moved to — see `applyViewport`. `null` until the first one. */
  protected applied: Viewport | null = null

  /**
   * Where what each layer shows lies inside its surface, so the handles grip it rather than the
   * document — a cache, let go at every write of the layer (`pixelsWritten`): a placed picture
   * where `containIn` laid it, until the layer is written again; a caption's words; else, for a
   * pixel layer, the bounds of its pixels, read back off them the next time its box is asked for
   * (`frameOf`), `null` when they show nothing — never at open, never during a drag of the box.
   *
   * Derived, never stored: a document rebuilt from its manifest arrives with the same answer.
   * Invariant 3 holds — nothing here is a fact the state and the pixels do not already carry.
   */
  protected readonly contents = new Map<string, Rect | null>()

  /** Families already asked of the page, whether they arrived or not — see `registerFace`. */
  protected readonly faces = new Set<string>()

  protected readonly groups = new Map<string, Container>()

  /** One per clipped layer, keyed by it: a run of three on one base takes three proxies. */
  protected readonly clips = new Map<string, ClipProxy>()

  /**
   * The stencil pass in flight, the selection it was cut from, and the stencil it owns. Held as
   * the triple because they are not the same thing to free: the holder's other children are
   * borrowed — a stroke's stamps, a fill's sheet — and only the stencil is the pass's own. `of`
   * keeps it while that very selection object is still the one.
   */
  protected clipping: { of: CanvasSelection; holder: Container; stencil: Graphics } | null = null

  /** One grading pass per adjustment layer, holding the filter it applies. */
  protected readonly adjustments = new Map<string, AdjustPass>()

  /** What each drawn layer — a caption, a shape — was last rasterized from, so a redraw is rare. */
  protected readonly drawings = new Map<string, string>()

  /**
   * What was asked of surfaces whose pixels are not in yet — a mask's fill, its move —, by surface,
   * in the order asked (`afterPixels`).
   */
  protected readonly awaitingPixels = new Map<string, AwaitingPixels[]>()

  /**
   * Pictures composed for layers that do not exist yet — see `flattenInto` —, each with whether it
   * carries its layer's claim (`LayerSurface.fromDocument`): the layer's own pixels, which its
   * `source` must not be drawn over once poured — a flatten, a duplicate's copy of a claimed
   * surface (`copyInto`), an undo's copy of one (`restoreSurfaces`).
   */
  protected readonly pendingPictures = new Map<string, HeldPicture>()

  /**
   * Saved pixels not in their surface yet, by surface: waiting for it — the document layer writes
   * the stack into the store, and the engine only hears about it a React commit later, so a picture
   * read off the disk almost always arrives before the layer it fills — or `loading`, on their way
   * into it (`loadPixelsInto`), which is blank until they land. A duplicate made meanwhile decodes
   * the same bytes itself (`copyInto`), and a read of the whole picture waits for them all.
   */
  protected readonly incomingBytes = new Map<string, IncomingBytes>()

  /** The disc a tip is drawn from (`tipFor`), softened by `softener` when the tip is soft. */
  protected readonly disc = new Graphics()

  /**
   * What `fill` paints with, and a moved mask's strips (`shiftMask`), traced again at each use: the
   * strips at every move of a drag.
   */
  protected readonly fillSheet = new Graphics()

  /**
   * What softens the edge of a tip. One instance, tuned when a tip is drawn and never per dab: a
   * filter rebuilt inside a `pointermove` would recompile a shader hundreds of times across one
   * stroke.
   */
  protected readonly softener = gaussianPasses()

  /** Carries the map back into a surface's own pixels — see `inSurfaceSpace`. */
  protected readonly paintSpace = new Container()

  /**
   * What `inSurfaceSpace` and a stroke's nodes are placed by (`matrixOf`): one for every dab, each
   * node copying the one it is placed by.
   */
  protected readonly paintMatrix = new Matrix()

  /**
   * A move's dabs made whole (`footprinting`): where the clone stamp reads its source again. One
   * pass, hung once, as the softener is.
   */
  protected readonly footprint = new Container()

  /** Where a stroke's tiles come from and go back to (`TILE_SPARE_BYTES`). */
  protected readonly spares = new TextureSpares(TILE_SPARE_BYTES)

  /** What a read back is made straight through on WebGL 2 (`straightPixels`), held as the softener is. */
  protected readonly straightening = straighteningPass()

  /** What a picture of bytes is laid through on a float picture's light (`drawTexture`). */
  protected readonly linearizing = linearPass()

  /**
   * What lays a caption's or a shape's light on a float picture, one per part drawn in the same
   * render — a caption's words or a shape's inside are its fill (`lightUp`).
   */
  protected inks: Partial<Record<InkPart, KeptInk>> = {}

  /** What `options` draws, read back straight through the engine's own pass (`straightPixels`). */
  protected readStraight(renderer: Renderer, options: ReadOptions): RgbaImage {
    return straightPixels(renderer, options, this.straightening)
  }

  /** The same, as a canvas the browser encodes (`straightCanvas`). */
  protected canvasStraight(renderer: Renderer, options: ReadOptions): ICanvas {
    return straightCanvas(renderer, options, this.straightening)
  }

  /**
   * Whether the renderer took the blends and the GLSL ES 3.00 passes the strokes write with
   * (`registerStrokeBlends`): WebGL 2. Without them, every write is refused (`paintNoWebGL`).
   */
  protected strokeBlends = false

  /**
   * The format the picture's surfaces hold their pixels in: bytes, or the half or full floats of a
   * float picture (`CanvasState.depth`) — what every texture made of a surface takes too.
   */
  protected get surfaceFormat(): SurfaceFormat {
    return this.heldIn ?? surfaceFormatOf(this.state?.depth)
  }

  /**
   * The format a float picture is held in when the page cannot hold its own, set once mounted
   * (`holdFloats`): half floats where full ones neither blend nor filter, bytes where no float
   * draws at all. Null: its depth's own.
   */
  protected heldIn: SurfaceFormat | null = null

  /** Whether the picture's surfaces hold light in floats: painted, graded and read in linear light. */
  protected get linear(): boolean {
    return isFloatFormat(this.surfaceFormat)
  }

  /**
   * Whether the page holds the picture's light in floats (`holdFloats`): held in bytes instead, it
   * is shown, cut at 1, but every write and every save is refused (`paintNoFloat`). Always for a
   * picture of bytes.
   */
  protected get floatsHeld(): boolean {
    return !this.state?.depth || this.linear
  }

  /** What a float picture is shown through on the screen (`viewTransform`), once mounted. */
  protected viewing: ViewTransform | null = null

  /** Whether the screen is shown through `viewing` now (`viewScreen`). */
  private screenViewed = false

  /**
   * The screen shown through the view of a float picture, or not — while it shows a mask alone, a
   * coverage in greys, which no exposure, curve or encoding of light concerns.
   */
  protected viewScreen(viewed: boolean): void {
    if (!this.viewing || viewed === this.screenViewed) return
    this.screenViewed = viewed
    this.screenClip.filters = viewed ? [this.viewing] : []
  }

  /** What shows a float picture's light as the eye sees it wears: its view; nothing, on bytes. */
  protected get viewPasses(): Filter[] {
    return this.viewing ? [this.viewing] : []
  }

  /**
   * `run` with `node` read as the screen shows a float picture: through its view. What it is hung
   * on wears no pass of its own — the world, a holder made for the read.
   */
  protected throughView<T>(node: Container, run: () => T): T {
    if (!this.viewing) return run()
    node.filters = this.viewPasses
    try {
      return run()
    } finally {
      node.filters = null
    }
  }

  /**
   * What `read` draws of a float picture, read back as full floats, straight, in the format its
   * surfaces hold (`readFloat`).
   */
  protected readLight(renderer: Renderer, read: FloatRead) {
    return readFloat(renderer, read, this.straightening, this.surfaceFormat)
  }

  protected readonly overlay = new CanvasOverlay(() => this.scene())

  /** Built with the renderer, in `mount`: a tile is a texture, and there is none before then. */
  protected patches: PixelPatches | null = null

  /** What draws each styled layer's look, built with the renderer as the tiles are. */
  protected styler: LayerStyler | null = null

  protected resizer: ResizeObserver | null = null

  protected stopPaletteWatch: (() => void) | null = null

  /** The pointer, so a click before React has armed anything cannot write on the picture. */
  protected tool: CanvasTool = 'move'

  protected painting: PaintSurface = 'pixels'

  protected brush: BrushSettings = DEFAULT_BRUSH

  /** The background colour, where a gradient ends: the brush's colour is where it starts. */
  protected background = WHITE

  protected state: CanvasState | null = null

  protected view: CanvasView = DEFAULT_VIEW

  protected hostSize: Size = { width: 0, height: 0 }

  protected colors: OverlayColors = FALLBACK_COLORS

  protected rulerFont = FALLBACK_RULER_FONT

  /** What the graduations are written in. `undefined` is the host's locale; `''` would throw. */
  protected language: string | undefined

  /** Read on resize rather than per event: `getBoundingClientRect` forces a layout. */
  protected bounds: DOMRect | null = null

  /** The tree's shape, as `placement` spells it: what tells a restack apart from a repaint. */
  protected stacking = ''

  protected gesture: Gesture = NO_GESTURE

  protected hover: HandleHit | null = null

  /** Whether the armed tool is currently saying it can do nothing here — see `refuses`. */
  protected refused = false

  /**
   * The last refusal, and what it was computed from. Memoised for the same reason `corners` is:
   * answering it walks the layer tree and inverts a matrix, and `hovering` runs per pointer move.
   */
  protected refusal: {
    of: CanvasState | null
    tool: CanvasTool
    painting: PaintSurface
    value: boolean
  } | null = null

  /**
   * The armed layer's corners, derived once per state. Reaching a layer flattens the whole tree,
   * and both the hover test and the overlay frame want the same answer on the same pointer move.
   *
   * Keyed on the state's identity, as `apply` keys its own work: `apply` replaces it wholesale,
   * so the document's size and the armed id ride along with the tree.
   */
  protected corners: { of: CanvasState | null; tool: CanvasTool | null; box: Corners | null } = {
    of: null,
    tool: null,
    box: null,
  }

  protected pointer: Point | null = null

  protected selection: CanvasSelection = null

  /** Which of the three the region tool draws. Pushed in by the bar, like the tool itself. */
  protected selectionShape: SelectionShape = 'rect'

  /** How a drag meets the selection already there, when no key at the press says otherwise. */
  protected selectionMode: SelectionMode = 'replace'

  /** What a click of the magic wand takes. Pushed in by the bar, like the selection mode. */
  protected wand: WandOptions = DEFAULT_WAND

  /** Which gradient the tool lays, and whether its colours run the other way. */
  protected gradient: GradientStyle = DEFAULT_GRADIENT

  /**
   * Where the tools that copy (`takesSource`) copy from, in document pixels: set by ⌥-click, null
   * until then.
   */
  protected sourcePoint: Point | null = null

  /**
   * How far from the hand they read: the source less the first press after it was set. Kept across
   * strokes until the next ⌥-click, so the copy stays aligned with the picture however many
   * strokes it takes — the "aligned" clone of professional editors.
   */
  protected sourceOffset: Point | null = null

  /** How hard the blur and sharpen brushes work, 0 to 1. Pushed in by the bar, like the wand's. */
  protected strength = DEFAULT_STRENGTH

  /** The stroke under way, if any — see `Stroke`. */
  protected stroking: Stroke | null = null

  /** The tips strokes stamped last, the latest first — see `tipFor`. */
  protected tips: Tip[] = []

  /** What strokes read the surface into, kept from one to the next — see `Working`. */
  protected reading: Working | null = null

  /**
   * What a stroke reads into beside `reading`, kept as it is: the clone stamp a move's footprint,
   * the healing brush its source — never both in one stroke.
   */
  protected aside: Working | null = null

  /**
   * The region a drag in add, subtract or intersect is carving. Kept apart from `selection`,
   * which goes on showing what it will be combined with until the hand comes up.
   */
  protected marquee: CanvasSelection = null

  /** Whether the hand rests where a press would drag the selection, which the cursor says. */
  protected overSelection = false

  protected shapeKind: ShapeKind = 'rectangle'

  protected shapeSides = 5

  /** The shape being dragged, drawn in the overlay until the hand comes up. */
  protected pending: ShapeGeometry | null = null

  /** The box a text drag is sizing, framed in the overlay until the hand comes up. */
  protected textBox: Rect | null = null

  /** The caption a field is typing: drawn by that field, so its own sprite stands aside. */
  protected editing: string | null = null

  /** The vector path the pen draws on and the overlay shows. Pushed in from the session. */
  protected activePath: string | null = null

  /** The slice the slice tool and the overlay light. Pushed in from the session. */
  protected activeSlice: string | null = null

  /**
   * The subpath of what the pen edits (`penTarget`, by its key) it goes on laying anchors at the
   * end of, until it is closed, Esc ends it, or the tool or the path changes; null, the next press
   * starts another. The hand's own, as a stroke under way is: a session or an agent has no use for it.
   */
  protected penOpen: { target: string; subpath: number } | null = null

  /**
   * The anchors the pen has selected on what it edits (`penTarget`, by its key) — filled in the
   * overlay, what Delete takes out (`image.removeAnchors`) — and the anchor count of each subpath
   * they were picked on: a path whose count changed under them (an undo, a call) names other
   * anchors, and holds none selected.
   */
  protected penPicked: { target: string; anchors: AnchorRef[]; counts: string } | null = null

  /** The anchor or handle of the active path under the hand, lit in the overlay. */
  protected penLit: PathHit | null = null

  /** The cursor the pen or the slice tool turned the pointer to, so a tool change gives it back. */
  protected vectorCursor: string | null = null

  /** The paragraph captions holding more words than their box shows — the ⊞ grip says so. */
  protected readonly overflowing = new Set<string>()

  /**
   * The crop frame, once placed. Outlives its drag on purpose — that is what makes the grips
   * real, and what ⏎ applies and ⎋ drops. Session state, like the selection, and held in the
   * session as it is: a frame nobody committed is not something ⌘Z should have to know about.
   */
  protected cropping: Rect | null = null

  /** The frame to tell once a frame, wrapped as the selection's is — see `setCropping`. */
  protected publishingCrop: { frame: Rect | null } | null = null

  protected cropFrame = 0

  /** Wrapped, so a pending `null` is told apart from nothing pending — see `publishSelection`. */
  protected publishingSelection: { selection: CanvasSelection } | null = null

  protected selectionFrame = 0

  /** Moved locally, published to React once a frame — see `moveTo`. */
  protected publishing: Viewport | null = null

  /** The last one React was told about, so its echo can be told apart from a command. */
  protected published: Viewport | null = null

  protected publishFrame = 0

  /** Held space pans whatever the tool, as it does in every editor. */
  protected spacing = false

  /** The view has never been framed on the document, so the first size does it. */
  protected framed = false

  /**
   * Bumped by every `mount` and every `dispose`. Compared after the `await` in `mount`: a stale
   * continuation must not claim a host that a newer mount — or a dispose — has already taken.
   */
  protected mounting = 0

  constructor(protected readonly options: CanvasEngineOptions) {
    this.footprint.filters = [footprinting()]
  }

  /** Says the pixels of surface `key` were written, at a version of their own. */
  protected wrote(key: string): number {
    this.writes += 1
    this.versions.set(key, this.writes)
    this.pixelsWritten(key)
    return this.writes
  }

  /**
   * Told after every write of surface `key` — what the thumbnails wait to settle
   * (`CanvasPictures`), and what makes its saved bytes stale (`CanvasEditing`).
   */
  protected pixelsWritten(_key: string): void {}
}
