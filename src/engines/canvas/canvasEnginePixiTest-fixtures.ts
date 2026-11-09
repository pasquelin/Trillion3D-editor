import { isRecord } from '@shared/guards'
import { EXTRACTED, gpu, type Placed } from './canvasEngineState-fixtures'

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
  clear(): this {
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
    return this
  }
  fill(style?: unknown): this {
    gpu.fills.push(style)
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

/** A style pass: a quad drawn with a shader of its own, which the renderer reads as it draws. */
class Mesh extends Container {
  readonly shader: ShaderDouble

  constructor(options: { shader: ShaderDouble }) {
    super()
    this.shader = options.shader
  }
}

/**
 * A mesh's shader as the pass drew with it: its uniforms and textures copied then, as the next pass
 * through the same mesh changes them.
 */
function drawnWith(node: object): { fragment: string; resources: Record<string, unknown> } | null {
  if (!(node instanceof Mesh)) return null
  const resources = Object.fromEntries(
    Object.entries(node.shader.resources).map(([name, value]) =>
      isRecord(value) && isRecord(value.uniforms)
        ? [name, { uniforms: { ...value.uniforms } }]
        : [name, value],
    ),
  )
  return { fragment: node.shader.glProgram.fragment, resources }
}

const pixiDouble = {
  Application: class {
    readonly canvas = document.createElement('canvas')
    readonly stage = new Container()
    readonly renderer = {
      render: (options?: { target?: { id: number }; container?: Placed; clear?: boolean }) => {
        gpu.renders += 1
        gpu.drawing?.()
        if (options?.target) {
          gpu.painted.push(options.target.id)
          if (options.container) {
            // What the pass drew, as it stood then: the nodes are reused, and moved, by the next.
            const { position, children } = options.container
            gpu.passes.push({
              target: options.target.id,
              container: options.container,
              at: { x: position.x, y: position.y },
              children: [...children],
              clear: options.clear ?? false,
              shader: drawnWith(options.container),
            })
          }
        } else gpu.screen.push('frame')
        // Read HERE and not off the container afterwards: a pass frees its own holder, so the
        // mask is gone by the time a case could look for it.
        if (options?.container?.mask) gpu.masked += 1
      },
      view: { renderTarget: { id: -1 } },
      renderTarget: {
        bind: (options: { target: { id: number }; clear?: boolean }) => {
          if (options.target.id === -1 && options.clear) gpu.screen.push('clear')
        },
      },
      extract: {
        pixels: (options: {
          target?: object
          frame?: { x: number; y: number; width: number; height: number }
        }) => {
          gpu.drawing?.()
          // As Pixi reads: a texture handed alone is read whole, its frame ignored.
          if (options.frame && options.target instanceof Container) gpu.sampled.push(options.frame)
          return { pixels: Uint8ClampedArray.from(gpu.pixels) }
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
  defaultFilterVert: '',
  Filter: {
    defaultOptions: { resolution: 1 },
    // What `Filter.from` builds, reduced to what the engine writes into it — each group of its
    // resources as uniforms, a value per name, as Pixi's `UniformGroup` holds them — what it was
    // built from, a padding, and how it lets go.
    from: (options: { resources?: Record<string, Record<string, { value: unknown }>> }) => {
      const leaving: (() => void)[] = []
      const groups = Object.entries(options.resources ?? {}).map(([name, group]) => [
        name,
        { uniforms: Object.fromEntries(Object.entries(group).map(([key, at]) => [key, at.value])) },
      ])
      return {
        options,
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
  /** What an adjustment's tone table is uploaded through: each update is one upload. */
  BufferImageSource: class {
    resource: Uint8Array
    readonly style = { scaleMode: 'nearest' }
    constructor(options: { resource: Uint8Array }) {
      this.resource = options.resource
    }
    update(): void {
      gpu.tones.push(this.resource)
    }
    destroy(): void {
      gpu.texturesDestroyed += 1
    }
  },
  AlphaFilter: class {
    destroy(): void {}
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

    constructor(texture?: unknown) {
      super()
      this.texture = texture ?? null
      // The world is private, so this registry is the only way a test can read what the
      // engine wrote onto a layer's sprite.
      gpu.sprites.push(this)
    }
  },
  Assets: {
    load: (options: { src: string; parser?: string }) => {
      gpu.loaded.push(options)
      if (gpu.refuseLoad) return Promise.reject(new Error('gone'))
      return Promise.resolve({ width: 200, height: 100 })
    },
    // Saved pixels go in through a blob URL the loader is then told to forget: its cache is
    // keyed on the whole source string, and a data URL of a 4K layer would sit in it for good.
    unload: (src: string) => {
      gpu.unloaded.push(src)
      return Promise.resolve()
    },
  },
  Text: class extends Container {},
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
    /** Pixi's white: what a pass draws its quad with, and binds where it reads nothing. */
    static readonly WHITE = { source: { label: 'white' }, width: 1, height: 1 }

    readonly source: unknown
    readonly frame: unknown
    updates = 0
    destroyed = false

    constructor(options: { source?: unknown; frame?: unknown } = {}) {
      this.source = options.source ?? null
      this.frame = options.frame ?? null
    }

    update(): void {
      this.updates += 1
    }

    destroy(): void {
      this.destroyed = true
    }
  },
  RenderTexture: {
    create: (options: { width: number; height: number }) => {
      const id = gpu.texturesCreated
      gpu.texturesCreated += 1
      const texture = {
        id,
        width: options.width,
        height: options.height,
        destroyed: false,
        // A stable object, which the patch store lifts sub-frames off. Its style counts its
        // updates: in Pixi 8.19 a sampling written without one never reaches the GPU.
        source: {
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
    },
  },
}

export { pixiDouble }
