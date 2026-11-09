import { type Renderer, type Texture, TexturePool } from 'pixi.js'
import { isWebGL2 } from './shaderPrelude'
import { formatOf, isFloatFormat, BYTES, type SurfaceFormat } from './surfaceFormat'

/**
 * Whether the page can hold a float picture of `format`: WebGL 2 and its float colour buffers
 * (`EXT_color_buffer_float`) — a half float is blended and filtered then — and for full floats
 * blending (`EXT_float_blend`) and filtering (`OES_texture_float_linear`) too, which Pixi turns on
 * for neither: asking for an extension is what turns it on. Bytes always.
 */
export function floatSupport(renderer: Renderer, format: SurfaceFormat): boolean {
  if (!isFloatFormat(format)) return true
  if (!isWebGL2(renderer)) return false
  const { gl } = renderer
  if (!gl.getExtension('EXT_color_buffer_float')) return false
  if (format === 'rgba16float') return true
  return !!gl.getExtension('EXT_float_blend') && !!gl.getExtension('OES_texture_float_linear')
}

/**
 * Pixi's pool of passing textures, the one every filter, mask and blend pass draws through: one
 * for the whole window, keyed by size alone, in bytes. A float picture's passes would round what
 * they carry to eight bits there, values past 1 cut. Its engine draws with a pool of its format
 * (`renderInFormat`), each pool's textures kept apart — Pixi's own being the bytes'.
 */
type Pool = Record<number, Texture[]>

/**
 * `TexturePool`'s private table, swapped while an engine of floats draws, and the key each texture
 * it handed out was filed under. Pixi offers no way to keep two formats apart: its filters, masks
 * and blends take their textures from this one pool, of the whole window, and no renderer can be
 * given another. Reached into as Pixi 8.20.1 makes it — `poolHeld` says whether it still is.
 */
type PoolInside = { _texturePool: Pool; _poolKeyHash: Record<number, number> }

// `as`: the table is private to Pixi's pool, which offers no way to keep two formats apart.
const inside = (): PoolInside => TexturePool as unknown as PoolInside

/** Whether `value` is an object of keys, as the pool's table and keys are. */
const isTable = (value: unknown): boolean => typeof value === 'object' && value !== null

/**
 * Whether Pixi's pool is still what this reaches into — its table and keys, its options, its
 * return — as Pixi 8.20.1 makes it. A version that moved them would have a float picture's passes
 * drawn through the window's pool of bytes, its light cut at 1: its pictures are refused instead.
 */
export function poolHeld(): boolean {
  // `as`: read as maybe absent, which is what is being asked.
  const pool = TexturePool as unknown as Partial<PoolInside>
  return (
    isTable(pool._texturePool) &&
    isTable(pool._poolKeyHash) &&
    isTable(TexturePool.textureOptions) &&
    typeof TexturePool.returnTexture === 'function'
  )
}

/** The textures of each format, the bytes' being the table Pixi made. */
const pools = new Map<SurfaceFormat, Pool>()

/** The format the pool hands out now. */
let pooling: SurfaceFormat = BYTES

/** `run` with the pool handing out textures of `format`, and back as it was after. */
function within<T>(format: SurfaceFormat, run: () => T): T {
  if (format === pooling) return run()
  const pool = inside()
  // The table in use now, which Pixi replaces whole when it clears the pool.
  pools.set(pooling, pool._texturePool)
  const before = { format: pooling, options: TexturePool.textureOptions, table: pool._texturePool }
  let table = pools.get(format)
  if (!table) {
    table = {}
    pools.set(format, table)
  }
  pooling = format
  TexturePool.textureOptions = { ...before.options, format }
  pool._texturePool = table
  try {
    return run()
  } finally {
    // Kept as it stands: Pixi may have cleared the pool, and replaced its table, meanwhile.
    pools.set(format, pool._texturePool)
    pooling = before.format
    TexturePool.textureOptions = before.options
    pool._texturePool = before.table
  }
}

/** Whether a texture given back to the pool lands in the pool of its own format. */
let routed = false

/**
 * A texture given back to the pool goes to its format's — whoever gives it back, whenever: a
 * caption's texture is handed out while one engine draws and given back while another does.
 */
function routeReturns(): void {
  if (routed) return
  routed = true
  const give = TexturePool.returnTexture.bind(TexturePool)
  TexturePool.returnTexture = (texture, resetStyle) =>
    within(formatOf(texture), () => {
      // Its row may be gone from a table cleared since it was handed out.
      const pool = inside()
      const key = pool._poolKeyHash[texture.uid]
      if (key !== undefined) pool._texturePool[key] ??= []
      give(texture, resetStyle)
    })
}

/**
 * Makes `renderer` draw every pass of its own in textures of `format`: what an engine of a float
 * picture does once, when it mounts. Each engine has a renderer of its own, so the bytes of
 * every other picture and of the rest of the page go on as they were.
 */
export function renderInFormat(renderer: Renderer, format: SurfaceFormat): void {
  if (!isFloatFormat(format)) return
  routeReturns()
  const render = renderer.render.bind(renderer)
  // `as`: one argument forwarded, the options or the container — the overload with a second,
  // deprecated since Pixi 8.0, is never called here.
  renderer.render = ((options: Parameters<typeof render>[0]) =>
    within(format, () => render(options))) as Renderer['render']
}
