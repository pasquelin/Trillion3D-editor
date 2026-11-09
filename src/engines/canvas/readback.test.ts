import { beforeEach, describe, expect, it, vi } from 'vitest'

/** A texture as the double builds one: its size, its source, and whether it was let go. */
type Made = { width: number; height: number; source: { resolution: number }; destroyed: boolean }

/** What the read made, drew and laid, in order — reset before each case. */
const gpu: {
  made: Made[]
  rendered: {
    container: { texture: unknown; filters: unknown[] }
    target: unknown
    clear: boolean
  }[]
  filters: { fragment: string; destroyed: boolean }[]
  sprites: { destroyed: boolean }[]
  read: unknown[]
  laid: { pixels: number[]; width: number; height: number }[]
} = { made: [], rendered: [], filters: [], sprites: [], read: [], laid: [] }

function made(width: number, height: number, resolution: number): Made {
  const texture = {
    width,
    height,
    source: { resolution },
    destroyed: false,
    destroy: () => void (texture.destroyed = true),
  }
  return texture
}

vi.mock('pixi.js', () => ({
  RendererType: { WEBGL: 1, WEBGPU: 2 },
  // A texture of Pixi's own: none of the double's, which are all read as drawn containers are.
  Texture: class {},
  defaultFilterVert: 'vertex',
  RenderTexture: {
    create: (options: { width: number; height: number; resolution: number }) => {
      const texture = made(options.width, options.height, options.resolution)
      gpu.made.push(texture)
      return texture
    },
  },
  Sprite: class {
    filters: unknown[] = []
    destroyed = false
    constructor(readonly texture: unknown) {
      gpu.sprites.push(this)
    }
    destroy(): void {
      this.destroyed = true
    }
  },
  Filter: {
    from: (options: { gl: { fragment: string } }) => {
      const filter = {
        fragment: options.gl.fragment,
        destroyed: false,
        destroy: () => void (filter.destroyed = true),
      }
      gpu.filters.push(filter)
      return filter
    },
  },
  DOMAdapter: {
    get: () => ({
      createCanvas: (width: number, height: number) => ({
        width,
        height,
        getContext: () => ({
          putImageData: (image: { data: Uint8ClampedArray; width: number; height: number }) =>
            gpu.laid.push({ pixels: [...image.data], width: image.width, height: image.height }),
        }),
      }),
    }),
  },
}))

// Node has no `ImageData`: one that keeps what it is built from, as the browser's does.
vi.stubGlobal(
  'ImageData',
  class {
    constructor(
      readonly data: Uint8ClampedArray,
      readonly width: number,
      readonly height: number,
    ) {}
  },
)

const { shownBox, straightCanvas, straighteningPass, straightPixels } = await import('./readback')
const { FRAGMENT_PRELUDE } = await import('./shaderPrelude')

/** One half-transparent red, as WebGL holds it, premultiplied — and as it is, straight. */
const HELD = [127, 0, 0, 127]
const STRAIGHT = [255, 0, 0, 127]

/**
 * A renderer of `type` — WebGL at `webGLVersion` — drawing what it is asked to read into `drawn`,
 * a texture of 1 × 1 at a resolution of 2, whose reads hand back straight bytes for a texture the
 * read made, and `held` — premultiplied — for anything else.
 */
function renderer(type: number, webGLVersion = 2, held = HELD, drawn = made(1, 1, 2)) {
  return {
    drawn,
    // A double: only `type`, `gl`, the context's version, `render`, the texture generator and
    // `extract` are read.
    handed: {
      type,
      gl: {},
      context: { webGLVersion },
      render: (options: (typeof gpu.rendered)[number]) => void gpu.rendered.push(options),
      // A container drawn into a new texture, in the format asked.
      textureGenerator: { generateTexture: () => drawn },
      extract: {
        pixels: (options: { target: unknown }) => {
          gpu.read.push(options.target)
          // `as`: `includes` takes only what the list holds; a target that is no `Made` is not in it.
          const pixels = gpu.made.includes(options.target as Made) ? STRAIGHT : held
          return { pixels: Uint8ClampedArray.from(pixels), width: pixels.length / 4, height: 1 }
        },
        canvas: () => ({ pixi: true }),
      },
    } as unknown as Parameters<typeof straightPixels>[0],
  }
}

/** A container to read: never drawn by the double, which reads nothing of it. */
const CONTAINER = { target: {} as never }

beforeEach(() => {
  gpu.made = []
  gpu.rendered = []
  gpu.filters = []
  gpu.sprites = []
  gpu.read = []
  gpu.laid = []
})

describe('reading the GPU back', () => {
  /** The engine's pass, built once: a read never builds one. */
  const pass = () => {
    const built = straighteningPass()
    gpu.filters = []
    return built
  }

  it('reads WebGPU’s pixels as Pixi hands them, already straight, through no pass', () => {
    const { handed } = renderer(2)

    expect([...straightPixels(handed, CONTAINER, pass()).pixels]).toEqual(HELD)
    expect(gpu.rendered).toEqual([])
  })

  it('is made straight by a pass of GLSL ES 3.00, dividing each colour by its alpha', () => {
    straighteningPass()

    const [filter] = gpu.filters
    expect(filter?.fragment.startsWith(FRAGMENT_PRELUDE)).toBe(true)
    expect(filter?.fragment).toContain('colour.rgb / colour.a')
  })

  // On the page's thread, a loop over every byte of a 2048² layer took twice the pass and its read.
  it('makes WebGL 2’s straight on the GPU, in one pass through the engine’s own', () => {
    const { handed, drawn } = renderer(1)
    const straightening = pass()

    const read = straightPixels(handed, CONTAINER, straightening)

    expect([...read.pixels]).toEqual(STRAIGHT)
    // A texture the size and resolution of what was drawn, cleared, the drawing laid into it
    // through the pass it was handed; none built for the read.
    const [straight] = gpu.made
    expect(straight).toMatchObject({ width: 1, height: 1, source: { resolution: 2 } })
    expect(gpu.rendered).toHaveLength(1)
    const [laid] = gpu.rendered
    expect(laid).toMatchObject({ target: straight, clear: true })
    expect(laid?.container.texture).toBe(drawn)
    expect(laid?.container.filters).toEqual([straightening])
    expect(gpu.filters).toEqual([])
    expect(gpu.read).toEqual([straight])
    // What it made let go, and the drawing too, the read's own; the engine's pass kept.
    expect(straight?.destroyed).toBe(true)
    expect(gpu.sprites.every(sprite => sprite.destroyed)).toBe(true)
    expect(drawn.destroyed).toBe(true)
    // `as`: the double's filter is the plain object `Filter.from` built, which records its end.
    expect((straightening as unknown as { destroyed: boolean }).destroyed).toBe(false)
  })

  // WebGL 1 compiles no GLSL ES 3.00: its bytes are made straight on the page.
  it('makes WebGL 1’s straight on the page, a transparent pixel all nought', () => {
    const { handed } = renderer(1, 1, [127, 0, 0, 127, 25, 25, 25, 64, 9, 9, 9, 0, 10, 20, 30, 255])

    const read = straightPixels(handed, CONTAINER, pass())

    expect([...read.pixels]).toEqual([
      255, 0, 0, 127, 100, 100, 100, 64, 0, 0, 0, 0, 10, 20, 30, 255,
    ])
    expect(gpu.rendered).toEqual([])
  })

  it('leaves a texture it was asked to read as it found it', () => {
    const { handed, drawn } = renderer(1)

    straightPixels(handed, { target: drawn as never }, pass())

    expect(drawn.destroyed).toBe(false)
  })

  it('lays straight pixels into the canvas it encodes on WebGL, and keeps Pixi’s on WebGPU', () => {
    straightCanvas(renderer(1).handed, CONTAINER, pass())

    expect(gpu.laid).toEqual([{ pixels: STRAIGHT, width: 1, height: 1 }])
    expect(straightCanvas(renderer(2).handed, CONTAINER, pass())).toEqual({ pixi: true })
  })
})

describe('the box of what a layer shows', () => {
  /** A `width` × `height` picture showing the pixels `shown` names, at alpha 1 of 255. */
  function showing(width: number, height: number, shown: readonly [number, number][]) {
    const pixels = new Uint8ClampedArray(width * height * 4)
    for (const [x, y] of shown) pixels[(y * width + x) * 4 + 3] = 1
    return pixels
  }

  it('is the box of every pixel whose alpha is past 0, in whole pixels', () => {
    const pixels = showing(8, 6, [
      [2, 1],
      [5, 4],
      [1, 3],
    ])

    expect(shownBox(pixels, 8, 6)).toEqual({ x: 1, y: 1, width: 5, height: 4 })
  })

  it('is nothing for a picture showing nothing', () => {
    expect(shownBox(showing(4, 4, []), 4, 4)).toBeNull()
  })
})
