import { isRecord } from '@shared/guards'
import {
  EXTRACTED,
  gpu,
  type BuiltTexture,
  type Drawn,
  type Frame,
  type Placed,
} from './canvasEngineState-fixtures'

class Matrix {
  a = 1
  b = 0
  c = 0
  d = 1
  tx = 0
  ty = 0

  set(a: number, b: number, c: number, d: number, tx: number, ty: number): void {
    this.a = a
    this.b = b
    this.c = c
    this.d = d
    this.tx = tx
    this.ty = ty
  }
}

/** Pixi's `ObservablePoint`, reduced to what a test needs: a value it can read back. */
class Pair {
  x: number
  y: number

  constructor(value = 0) {
    this.x = value
    this.y = value
  }

  set(x: number, y = x): void {
    this.x = x
    this.y = y
  }
}

class Container {
  readonly children: Container[] = []
  parent: Container | null = null
  readonly position = new Pair()
  readonly scale = new Pair(1)
  readonly pivot = new Pair()
  readonly skew = new Pair()
  visible = true
  renderable = true
  alpha = 1
  rotation = 0
  blendMode = 'normal'
  label = ''
  filters: object[] = []
  mask: object | null = null
  maskChannel = 'red'
  size: { width: number; height: number } | null = null
  destroyed = false
  matrix: { a: number; b: number; c: number; d: number; tx: number; ty: number } | null = null

  constructor(options: { label?: string } = {}) {
    this.label = options.label ?? ''
    gpu.containers.push(this)
  }

  addChild(...children: Container[]): void {
    for (const child of children) {
      gpu.mutations += 1
      // Pixi reparents rather than sharing: a child belongs to one container at a time, and the
      // clipping proxies rely on it.
      child.parent?.removeChild(child)
      child.parent = this
      this.children.push(child)
    }
  }

  removeChild(child: Container): void {
    const at = this.children.indexOf(child)
    if (at < 0) return
    gpu.mutations += 1
    child.parent = null
    this.children.splice(at, 1)
  }

  setSize(width: number, height: number): void {
    this.size = { width, height }
  }

  setMask(options: { mask: Container | null; channel?: string }): void {
    this.mask = options.mask
    this.maskChannel = options.channel ?? 'red'
  }

  setFromMatrix(matrix: Matrix): void {
    this.matrix = {
      a: matrix.a,
      b: matrix.b,
      c: matrix.c,
      d: matrix.d,
      tx: matrix.tx,
      ty: matrix.ty,
    }
  }

  removeChildren(): void {
    gpu.mutations += this.children.length
    for (const child of this.children) child.parent = null
    this.children.length = 0
  }

  /** Recorded, and passed down: `destroy({ children: true })` takes the subtree with it. */
  destroy(options?: { children?: boolean }): void {
    this.destroyed = true
    if (options?.children) for (const child of this.children) child.destroy(options)
  }
}

class Graphics extends Container {
  /** The rectangles traced since the last `clear`: where a sheet lays what it is filled with. */
  rects: { x: number; y: number; width: number; height: number }[] = []

  clear(): this {
    this.rects = []
    return this
  }
  moveTo(): this {
    return this
  }
  lineTo(): this {
    return this
  }
  circle(): this {
    return this
  }
  rect(x: number, y: number, width: number, height: number): this {
    gpu.stamps.push({ x, y, width, height })
    this.rects.push({ x, y, width, height })
    return this
  }
  fill(style?: unknown): this {
    gpu.fills.push(style)
    return this
  }
  /** A polygon laid whole: its points, which a path shape's regions are read back by. */
  poly(points: { x: number; y: number }[]): this {
    gpu.polygons.push(points.map(point => ({ x: point.x, y: point.y })))
    return this
  }
  cut(): this {
    gpu.cuts += 1
    return this
  }
  stroke(style?: unknown): this {
    gpu.strokes.push(style)
    return this
  }
}

/** What a gradient sheet is filled with: built from its options, which a case reads back. */
class FillGradient {
  private readonly built: { options: Record<string, unknown>; destroyed: boolean }

  constructor(options: Record<string, unknown>) {
    this.built = { options, destroyed: false }
    gpu.gradients.push(this.built)
  }

  destroy(): void {
    this.built.destroyed = true
  }
}

/**
 * A node as a pass drew it: where it stood, the texture it showed — the id of the texture it is a
 * view of, and the part of it a view frames — what a sheet traced, how it was laid, and its own
 * children as they were drawn.
 */
function drawnNow(node: Placed): Drawn {
  // `as`: a node keeps what it shows as `unknown`; a sprite's is a built texture or a view of one.
  const texture = node.texture as
    | { id?: number; source?: { id?: number }; frame?: Frame | null; width?: number }
    | null
    | undefined
  const frame = texture?.frame ?? null
  return {
    node,
    x: node.position.x,
    y: node.position.y,
    shows: texture?.id ?? texture?.source?.id ?? null,
    frame: frame && { x: frame.x, y: frame.y, width: frame.width, height: frame.height },
    rects: 'rects' in node && Array.isArray(node.rects) ? [...node.rects] : [],
    alpha: node.alpha,
    visible: node.visible,
    blendMode: node.blendMode,
    tint: 'tint' in node && typeof node.tint === 'number' ? node.tint : null,
    filters: [...node.filters],
    mask: node.mask,
    inner: node.children.map(drawnNow),
  }
}

/** What `Shader.from` builds, reduced to what a style pass writes into it and how it lets go. */
type ShaderDouble = {
  glProgram: { vertex: string; fragment: string }
  resources: Record<string, unknown>
  destroy: () => void
}

/**
 * A resource as Pixi's `Shader` holds it: a group of `{ value }` entries becomes a `UniformGroup`,
 * a value per name; a texture's source is kept as it is.
 */
function resourceOf(value: unknown): unknown {
  if (!isRecord(value)) return value
  const entries = Object.entries(value)
  const group = entries.length > 0 && entries.every(([, at]) => isRecord(at) && 'value' in at)
  return group
    ? { uniforms: Object.fromEntries(entries.map(([key, at]) => [key, isRecord(at) && at.value])) }
    : value
}

/** What a read of a texture handed alone takes: all of it. Null for a node, read by its frame. */
function readWhole(target: object | undefined): Frame | null {
  if (!target || target instanceof Container || !('width' in target) || !('height' in target))
    return null
  const { width, height } = target
  return typeof width === 'number' && typeof height === 'number'
    ? { x: 0, y: 0, width, height }
    : null
}

/** A style pass: a quad drawn with a shader of its own, which the renderer reads as it draws. */
class Mesh extends Container {
  readonly shader: ShaderDouble

  constructor(options: { shader: ShaderDouble }) {
    super()
    this.shader = options.shader
  }
}

/**
 * The texture a pass draws into, by id: a texture built here carries its own, and a view of one —
 * what a stroke reads into — the id of what it is a view of.
 */
const targetOf = (target: { id?: number; source?: { id?: number } }): number =>
  target.id ?? target.source?.id ?? -1

/** The size a texture double reads off its frame or its source, when they carry one. */
function sizeOf(box: unknown): { width: number; height: number } | null {
  if (typeof box !== 'object' || box === null) return null
  const width = 'width' in box ? box.width : undefined
  const height = 'height' in box ? box.height : undefined
  return typeof width === 'number' && typeof height === 'number' ? { width, height } : null
}

/** A render texture of `width` × `height`, counted and listed as every built one is. */
function builtTexture(width: number, height: number, format = 'bgra8unorm'): BuiltTexture {
  const id = gpu.texturesCreated
  gpu.texturesCreated += 1
  const texture: BuiltTexture = {
    id,
    width,
    height,
    destroyed: false,
    // A stable object, which the patch store lifts sub-frames off, carrying the texture's id so a
    // view of it can be traced back. Its style counts its updates: in Pixi 8.19 a sampling written
    // without one never reaches the GPU.
    source: {
      id,
      format,
      scaleMode: 'linear',
      style: {
        updates: 0,
        update(): void {
          this.updates += 1
        },
      },
    },
    destroy: () => {
      gpu.texturesDestroyed += 1
      texture.destroyed = true
    },
  }
  gpu.textures.push(texture)
  return texture
}

/**
 * Pixi's blend filters, each reduced to the mode it lays its node in and how it lets go: what a
 * graded layer's node carries for its blend, read back by name.
 */
const blendPassDoubles = Object.fromEntries(
  [
    ['ColorBlend', 'color'],
    ['ColorBurnBlend', 'color-burn'],
    ['ColorDodgeBlend', 'color-dodge'],
    ['DarkenBlend', 'darken'],
    ['DifferenceBlend', 'difference'],
    ['DivideBlend', 'divide'],
    ['ExclusionBlend', 'exclusion'],
    ['HardLightBlend', 'hard-light'],
    ['HardMixBlend', 'hard-mix'],
    ['LightenBlend', 'lighten'],
    ['LinearBurnBlend', 'linear-burn'],
    ['LinearDodgeBlend', 'linear-dodge'],
    ['LinearLightBlend', 'linear-light'],
    ['LuminosityBlend', 'luminosity'],
    ['OverlayBlend', 'overlay'],
    ['PinLightBlend', 'pin-light'],
    ['SaturationBlend', 'saturation'],
    ['SoftLightBlend', 'soft-light'],
    ['SubtractBlend', 'subtract'],
    ['VividLightBlend', 'vivid-light'],
  ].map(([name, mode]) => [
    name,
    class {
      readonly blendMode = mode
      readonly blendRequired = true
      destroy(): void {
        gpu.filtersDestroyed += 1
      }
    },
  ]),
)

/** The blends Pixi lays the node a render is handed in: its own, `inherit` by default, or none. */
const LAID_AS_NORMAL: ReadonlySet<string> = new Set(['normal', 'inherit'])

/** The uniforms of a resource that is a uniform group; null for a texture's source. */
const uniformsIn = (resource: unknown): Record<string, unknown> | null =>
  isRecord(resource) && isRecord(resource.uniforms) ? resource.uniforms : null

/**
 * A group's uniforms as they stand, an array's values with them — a typed one's as a plain array:
 * a pass aimed again writes its arrays in place (`keptInk`), which a copy holding the same arrays
 * would show for every draw.
 */
const uniformsNow = (uniforms: Record<string, unknown>): Record<string, unknown> =>
  Object.fromEntries(
    Object.entries(uniforms).map(([name, value]) => [
      name,
      Array.isArray(value) || value instanceof Float32Array ? Array.from(value) : value,
    ]),
  )

/**
 * A mesh's shader as the pass drew with it: its uniforms and textures copied then, as the next pass
 * through the same mesh changes them.
 */
function drawnWith(node: object): { fragment: string; resources: Record<string, unknown> } | null {
  if (!(node instanceof Mesh)) return null
  const resources = Object.fromEntries(
    Object.entries(node.shader.resources).map(([name, value]) => {
      const uniforms = uniformsIn(value)
      return [name, uniforms ? { uniforms: uniformsNow(uniforms) } : value]
    }),
  )
  return { fragment: node.shader.glProgram.fragment, resources }
}

/** Uniform groups by name, each a value per uniform name: what a case reads of a pass. */
type Groups = Record<string, Record<string, unknown>>

/** The uniform groups of a pass, each copied as it stands; none for what is no pass. */
function groupsOf(filter: unknown): Groups {
  if (!isRecord(filter) || !isRecord(filter.resources)) return {}
  return Object.fromEntries(
    Object.entries(filter.resources).flatMap(([name, group]) => {
      const uniforms = uniformsIn(group)
      return uniforms ? [[name, uniformsNow(uniforms)]] : []
    }),
  )
}

/**
 * A pass as the double's `Filter.from` builds it — what it was built from, how it is hung, and
 * each group of its resources as uniforms, a value per name — `U` naming the groups a case reads.
 */
export type FilterPass<U extends Groups = Groups> = {
  options?: { gl?: { vertex?: string; fragment?: string } }
  clipToViewport?: boolean
  resolution?: number
  blendMode?: string
  resources: { [G in keyof U]?: { uniforms: U[G] } } & Record<string, unknown>
}

/**
 * What each pass held as it last drew — its resources, as a render found them: the engine lets go
 * of the textures a pass read once it has drawn, so its resources afterwards hold Pixi's white.
 */
const boundAtDraw = new WeakMap<object, Record<string, unknown>>()

/** The resources `filter` drew with, the last time it drew; its own when it never did. */
export function boundAt(filter: { resources: Record<string, unknown> }): Record<string, unknown> {
  return boundAtDraw.get(filter) ?? filter.resources
}

/**
 * One walk of the tree a render is handed: each pass hung in it, its resources noted as they stand
 * (`boundAt`), and the uniform groups of those hung on `node` and on its children (`hung`), in
 * order — a case may hand a render a node of its own, which holds neither.
 */
function passesIn(node: Placed, depth = 0): Groups[] {
  const filters: unknown = node.filters
  const children: unknown = node.children
  const hung: Groups[] = []
  if (Array.isArray(filters))
    for (const filter of filters) {
      if (isRecord(filter) && isRecord(filter.resources))
        boundAtDraw.set(filter, { ...filter.resources })
      if (depth < 2) hung.push(groupsOf(filter))
    }
  if (Array.isArray(children))
    for (const child of children) hung.push(...passesIn(child, depth + 1))
  return hung
}

/** The uniforms of `resources`' group `name`, as a pass ran with them — none when it has no such. */
export function uniformsOf(
  resources: Record<string, unknown>,
  name: string,
): Record<string, unknown> {
  return uniformsIn(resources[name]) ?? {}
}

const pixiDouble = {
  Application: class {
    readonly canvas = document.createElement('canvas')
    readonly stage = new Container()
    readonly renderer = {
      get type(): number | undefined {
        return gpu.rendererType
      },
      render: (options?: {
        target?: { id?: number; source?: { id?: number } }
        container?: Placed
        clear?: boolean
      }) => {
        gpu.renders += 1
        // Pixi lays the node it is handed in `normal`, whatever its own blend says: a read laid
        // in place of what was there, handed alone, went OVER what its texture held before.
        const root = options?.container?.blendMode ?? 'normal'
        if (!LAID_AS_NORMAL.has(root)) throw new Error(`A render handed a node in ${root}`)
        const target = options?.target && targetOf(options.target)
        const hung = options?.container ? passesIn(options.container) : []
        gpu.drawing?.(target)
        if (options?.target && target !== undefined) {
          gpu.painted.push(target)
          if (options.container) {
            // What the pass drew, as it stood then: the nodes are reused, and moved, by the next.
            const { position, children } = options.container
            gpu.passes.push({
              target,
              container: options.container,
              at: { x: position.x, y: position.y },
              children: [...children],
              drawn: children.map(drawnNow),
              clear: options.clear ?? false,
              shader: drawnWith(options.container),
              hung,
            })
          }
        } else gpu.screen.push('frame')
        // Read HERE and not off the container afterwards: a pass frees its own holder, so the
        // mask is gone by the time a case could look for it.
        if (options?.container?.mask) gpu.masked += 1
      },
      view: { renderTarget: { id: -1 } },
      /**
       * The WebGL calls a pass probes its program with, which compile whatever they are given —
       * or nothing, where a case refuses it (`refuseCompile`), saying no more.
       */
      gl: {
        VERTEX_SHADER: 0x8b31,
        FRAGMENT_SHADER: 0x8b30,
        LINK_STATUS: 0x8b82,
        createShader: () => ({}),
        shaderSource: () => undefined,
        compileShader: () => undefined,
        createProgram: () => ({}),
        attachShader: () => undefined,
        linkProgram: () => undefined,
        getProgramParameter: () => !gpu.refuseCompile,
        getShaderInfoLog: () => '',
        getProgramInfoLog: () => '',
        deleteProgram: () => undefined,
        deleteShader: () => undefined,
      },
      renderTarget: {
        bind: (options: { target: { id: number }; clear?: boolean }) => {
          if (options.target.id === -1 && options.clear) gpu.screen.push('clear')
        },
      },
      extract: {
        pixels: (options: {
          target?: { width?: number; height?: number }
          frame?: { x: number; y: number; width: number; height: number }
        }) => {
          gpu.drawing?.()
          // As Pixi reads: a texture handed alone is read whole, its frame ignored.
          const whole = readWhole(options.target)
          if (options.frame) gpu.sampled.push(whole ?? options.frame)
          else gpu.reads += 1
          // At the size read, as Pixi hands it back: the frame's, else the whole target's.
          const box = whole ?? options.frame ?? options.target
          return {
            pixels: Uint8ClampedArray.from(gpu.pixels),
            width: box?.width ?? 0,
            height: box?.height ?? 0,
          }
        },
        /**
         * What the engine extracts through now: a canvas, then a blob, never a string.
         *
         * `toBlob` and NOT `convertToBlob`, because that is the one a window's canvas gives: Pixi's
         * `generateCanvas` goes through `DOMAdapter.createCanvas()`, which is
         * `document.createElement('canvas')` in a window — an `HTMLCanvasElement`, which has
         * `toBlob`. `convertToBlob` belongs to `OffscreenCanvas`, in a worker. Faking that one
         * left the branch every ⌘S really takes untested.
         */
        canvas: (options: { frame?: unknown; resolution?: number }) => {
          gpu.drawing?.()
          gpu.extracted.push(options)
          // A URL of its own per extraction, as a thumbnail drawn again is a new picture.
          const drawn = gpu.extracted.length
          return {
            toDataURL: () => `data:image/png;base64,${drawn}`,
            toBlob: (give: (blob: Blob | null) => void) => {
              give(gpu.refuseEncode ? null : new Blob([EXTRACTED], { type: 'image/png' }))
            },
          }
        },
      },
    }

    async init(options: Record<string, unknown>): Promise<void> {
      gpu.init = options
    }
    resize(): void {
      gpu.resizes += 1
    }
    destroy(): void {}
  },
  // A source of some text: a filter whose program has none is one that never compiled.
  defaultFilterVert: 'void main(void) {}',
  // The double's renderer names no type unless a case asks (`gpu.rendererType`): its reads are
  // then taken as already straight, as WebGPU's are.
  RendererType: { WEBGL: 1, WEBGPU: 2 },
  Filter: {
    defaultOptions: { resolution: 1 },
    // What `Filter.from` builds, reduced to what the engine writes into it — each group of its
    // resources as uniforms, a value per name, as Pixi's `UniformGroup` holds them — what it was
    // built from, a padding, and how it lets go.
    from: (options: {
      gl?: { vertex: string; fragment: string }
      resources?: Record<string, Record<string, { value: unknown }>>
    }) => {
      const leaving: (() => void)[] = []
      const groups = Object.entries(options.resources ?? {}).map(([name, group]) => [
        name,
        { uniforms: Object.fromEntries(Object.entries(group).map(([key, at]) => [key, at.value])) },
      ])
      return {
        options,
        // The sources as handed, where Pixi's program holds them once prepared.
        glProgram: options.gl,
        padding: 0,
        resources: { adjustUniforms: { uniforms: {} }, ...Object.fromEntries(groups) },
        once: (_event: string, listener: () => void) => void leaving.push(listener),
        destroy: () => {
          gpu.filtersDestroyed += 1
          for (const listener of leaving) listener()
        },
      }
    },
  },
  /**
   * What an adjustment's tone table is uploaded through — each update is one upload — and what a
   * picture of bytes is laid on the card through: each one built is listed with what it was given.
   */
  BufferImageSource: class {
    resource: Uint8Array
    readonly width: number
    readonly height: number
    /** The format asked, which the engine reads back (`formatOf`): bytes when none is. */
    readonly format: string
    readonly style = { scaleMode: 'nearest' }
    constructor(options: {
      resource: Uint8Array | Float32Array
      alphaMode?: string
      width?: number
      height?: number
      format?: string
    }) {
      this.width = options.width ?? 0
      this.height = options.height ?? 0
      this.format = options.format ?? 'bgra8unorm'
      const { resource } = options
      const image = { width: this.width, height: this.height }
      // A float picture's file poured in floats: what its tests read, no byte of it.
      if (resource instanceof Float32Array) {
        gpu.floatUploads.push({ ...image, pixels: resource })
        this.resource = new Uint8Array(0)
        return
      }
      this.resource = resource
      gpu.buffers.push({ resource, alphaMode: options.alphaMode ?? null })
      if (options.alphaMode === 'premultiply-alpha-on-upload')
        gpu.byteUploads.push({ ...image, pixels: resource })
    }
    update(): void {
      gpu.tones.push(this.resource)
    }
    destroy(): void {
      gpu.texturesDestroyed += 1
    }
  },
  AlphaFilter: class {
    alpha = 1
    destroy(): void {}
  },
  ...blendPassDoubles,
  /** Pixi's mask pass, reduced to the sprite it cuts by: what a layer drawn apart is cut with. */
  MaskFilter: class {
    sprite: object
    constructor(options: { sprite: object }) {
      this.sprite = options.sprite
    }
    setSprite(sprite: object): void {
      this.sprite = sprite
    }
    destroy(): void {
      gpu.filtersDestroyed += 1
    }
  },
  /** What inverts a mask: it only has to be hung, and let go. */
  ColorMatrixFilter: class {
    negative(): void {}
    destroy(): void {}
  },
  Container,
  FillGradient,
  Graphics,
  Matrix,
  Mesh,
  /** The quad a style pass is drawn over: built once, let go with the passes. */
  Geometry: class {
    destroy(): void {}
  },
  Shader: {
    from: (options: {
      gl: { vertex: string; fragment: string }
      resources: Record<string, unknown>
    }): ShaderDouble => ({
      glProgram: options.gl,
      resources: Object.fromEntries(
        Object.entries(options.resources).map(([name, value]) => [name, resourceOf(value)]),
      ),
      destroy: () => {
        gpu.shadersDestroyed += 1
      },
    }),
  },
  /** Pixi's colour-space helpers in GLSL, which a style's overlay blends through: none run here. */
  hslgl: '',
  Sprite: class extends Container {
    /** What it draws: which surface, copy or tile a sprite was cut from is a case's question. */
    texture: unknown

    /** What its colour is multiplied by: a stroke's coverage is laid in the ink. */
    tint = 0xffffff

    constructor(texture?: unknown) {
      super()
      this.texture = texture ?? null
      // The world is private, so this registry is the only way a test can read what the
      // engine wrote onto a layer's sprite.
      gpu.sprites.push(this)
    }
  },
  Text: class extends Container {
    readonly text: string
    constructor(options: { text?: string } = {}) {
      super()
      this.text = options.text ?? ''
    }
  },
  TextStyle: class {
    constructor(readonly options: Record<string, unknown> = {}) {}
  },
  /** Ten pixels a character, eight up and two down: a caption on a path is laid by these. */
  CanvasTextMetrics: {
    measureText: (text: string) => ({
      width: [...text].length * 10,
      fontProperties: { ascent: 8, descent: 2, fontSize: 10 },
    }),
  },
  // Carries its four numbers: the eyedropper's whole point is which frame it asks for.
  Rectangle: class {
    constructor(
      public x: number,
      public y: number,
      public width: number,
      public height: number,
    ) {}
  },
  /**
   * A cut of a texture: what it was cut from, where, how often it was told its frame moved, and
   * whether it was let go.
   */
  Texture: class {
    /** Pixi's one white texel: what a pass's sampler is given until a dab names its own. */
    static readonly WHITE = { source: { id: -2, label: 'white' }, width: 1, height: 1 }

    /** What a sprite or a sampler is left on once its own texture goes. */
    static readonly EMPTY = { source: { empty: true } }

    readonly source: unknown
    readonly frame: unknown
    updates = 0
    destroyed = false

    constructor(options: { source?: unknown; frame?: unknown } = {}) {
      this.source = options.source ?? null
      this.frame = options.frame ?? null
    }

    /** Over a picture already decoded: a bitmap reduced as it was decoded (`drawBitmap`). */
    static from(source: unknown): { source: unknown } {
      return new this({ source })
    }

    /**
     * As Pixi sizes a texture: its frame's — as it stands now, a view being framed again and again
     * — or the whole of its source's.
     */
    get width(): number {
      return (sizeOf(this.frame) ?? sizeOf(this.source))?.width ?? 0
    }

    get height(): number {
      return (sizeOf(this.frame) ?? sizeOf(this.source))?.height ?? 0
    }

    update(): void {
      this.updates += 1
    }

    destroy(): void {
      this.destroyed = true
    }
  },
  RenderTexture: {
    create: (options: { width: number; height: number; format?: string }) =>
      builtTexture(options.width, options.height, options.format),
  },
  /** Pixi's pool of passing textures, which an engine of floats draws through apart. */
  TexturePool: {
    textureOptions: {},
    _texturePool: {},
    _poolKeyHash: {},
    returnTexture: () => undefined,
  },
}

/** Pixi's white pixel, as the double holds it: what a pass is left bound to once it has drawn. */
const WHITE_SOURCE = pixiDouble.Texture.WHITE.source

export { pixiDouble, WHITE_SOURCE }
