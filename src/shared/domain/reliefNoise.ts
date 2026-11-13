import { createRandom } from '@shared/random'

/**
 * Procedural relief: a seeded gradient-noise heightfield a new terrain can start from. An editor
 * addition (ADS has none). Pure and synchronous, so the store, the bridge or a worker can run it.
 * The result is normalised to [0, 1]; the caller scales it to metres.
 */

export type ReliefNoiseKind = 'fbm' | 'ridged' | 'billow'

/** Every kind once, whatever joins the union (a record misses none): no zod here, a worker runs it. */
const KINDS: Record<ReliefNoiseKind, null> = { fbm: null, ridged: null, billow: null }

/** Every kind, the default first: what the row lists, the action takes and the key guard reads. */
// `as`: `Object.keys` widens to strings; the record's keys are exactly the kinds.
export const RELIEF_NOISE_KINDS = Object.keys(KINDS) as readonly ReliefNoiseKind[]

/** Out-of-range values are clamped to the documented range; a non-finite one takes the default. */
export type ReliefNoise = {
  /** Integer; the same seed gives the same relief. */
  seed: number
  /** fbm: rolling hills. ridged: sharp crests. billow: rounded hills, creased valleys. */
  kind: ReliefNoiseKind
  /** Metres between the largest hills (the base wavelength), whatever the grid resolution. */
  scale: number
  /** 1..10 layers of detail. */
  octaves: number
  /** 0..1, amplitude kept from one octave to the next. */
  persistence: number
  /** 1..4, frequency multiplier from one octave to the next. */
  lacunarity: number
  /** 0..1 domain-warp strength: bends the hills into folds. */
  warp: number
  /** 0..1: 0 none, 1 pushes the edges down to 0 (an island). */
  falloff: number
  /** 0 none, else the number of steps. */
  terraces: number
  /** 0 none, else passes (0..10) of a cheap thermal and droplet erosion. */
  erosion: number
}

export const DEFAULT_RELIEF_NOISE: ReliefNoise = {
  seed: 1,
  kind: 'fbm',
  scale: 64,
  octaves: 5,
  persistence: 0.5,
  lacunarity: 2,
  warp: 0,
  falloff: 0,
  terraces: 0,
  erosion: 0,
}

const MAX_OCTAVES = 10
const MAX_EROSION = 10
/** At full warp, how far a point is pushed, in base wavelengths. */
const WARP_REACH = 0.8
/** Where the island falloff starts, as a fraction of the half extent. */
const FALLOFF_START = 0.3
/** Fraction of each terrace spent climbing to the next one; the rest is flat. */
const TERRACE_RISE = 0.25
/** Feedback that keeps ridged detail on the crests. */
const RIDGE_GAIN = 2
/** Brings 2D simplex noise with unit gradients to about [-1, 1]. */
const SIMPLEX_SCALE = 99.2
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5))

/** Row-major `width × height` elevations in [0, 1]; all 0 when the field is constant. */
export function generateRelief(
  grid: { width: number; height: number },
  size: { x: number; z: number },
  noise: ReliefNoise,
): Float32Array {
  const { width, height } = grid
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
    throw new Error('A relief grid needs a whole, positive width and height')
  }
  const settings = sanitised(noise)
  const field = noiseField(width, height, size, settings)
  normalise(field)
  if (settings.falloff > 0) {
    sink(field, width, height, settings.falloff)
    normalise(field)
  }
  if (settings.terraces > 0) terrace(field, settings.terraces)
  if (settings.erosion > 0) {
    erode(field, width, height, settings.erosion, settings.seed)
    normalise(field)
  }
  return field
}

function sanitised(noise: ReliefNoise): ReliefNoise {
  const fallback = DEFAULT_RELIEF_NOISE
  return {
    seed: Number.isFinite(noise.seed) ? Math.trunc(noise.seed) : fallback.seed,
    kind: RELIEF_NOISE_KINDS.includes(noise.kind) ? noise.kind : fallback.kind,
    scale: clamp(noise.scale, 1e-3, Infinity, fallback.scale),
    octaves: Math.round(clamp(noise.octaves, 1, MAX_OCTAVES, fallback.octaves)),
    persistence: clamp(noise.persistence, 0, 1, fallback.persistence),
    lacunarity: clamp(noise.lacunarity, 1, 4, fallback.lacunarity),
    warp: clamp(noise.warp, 0, 1, fallback.warp),
    falloff: clamp(noise.falloff, 0, 1, fallback.falloff),
    terraces: Math.round(clamp(noise.terraces, 0, Infinity, fallback.terraces)),
    erosion: Math.round(clamp(noise.erosion, 0, MAX_EROSION, fallback.erosion)),
  }
}

function clamp(value: number, min: number, max: number, fallback: number): number {
  return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback
}

function noiseField(
  width: number,
  height: number,
  size: { x: number; z: number },
  settings: ReliefNoise,
): Float32Array {
  const random = createRandom(settings.seed).next
  const simplex = simplexOf(random)
  const { kind, octaves, persistence, lacunarity, warp } = settings

  // Each octave is turned and shifted so their lattices never line up.
  const cosines = new Float64Array(octaves)
  const sines = new Float64Array(octaves)
  const shifts = new Float64Array(octaves * 2)
  for (let octave = 0; octave < octaves; octave++) {
    cosines[octave] = Math.cos(octave * GOLDEN_ANGLE)
    sines[octave] = Math.sin(octave * GOLDEN_ANGLE)
    shifts[octave * 2] = random() * 256
    shifts[octave * 2 + 1] = random() * 256
  }
  const warpShifts = [random() * 256, random() * 256, random() * 256, random() * 256]

  // In base wavelengths per sample, so `scale` is metres whatever the resolution.
  const stepX = width > 1 ? size.x / (width - 1) / settings.scale : 0
  const stepZ = height > 1 ? size.z / (height - 1) / settings.scale : 0

  const field = new Float32Array(width * height)
  for (let sz = 0; sz < height; sz++) {
    for (let sx = 0; sx < width; sx++) {
      let px = sx * stepX
      let pz = sz * stepZ
      if (warp > 0) {
        const bendX = warpNoise(simplex, px + warpShifts[0], pz + warpShifts[1])
        const bendZ = warpNoise(simplex, px + warpShifts[2], pz + warpShifts[3])
        px += bendX * warp * WARP_REACH
        pz += bendZ * warp * WARP_REACH
      }

      let sum = 0
      let amplitude = 1
      let frequency = 1
      let weight = 1
      for (let octave = 0; octave < octaves; octave++) {
        const u = px * frequency
        const v = pz * frequency
        const n = simplex(
          u * cosines[octave] - v * sines[octave] + shifts[octave * 2],
          u * sines[octave] + v * cosines[octave] + shifts[octave * 2 + 1],
        )
        if (kind === 'fbm') sum += n * amplitude
        else if (kind === 'billow') sum += Math.abs(n) * amplitude
        else {
          let signal = 1 - Math.abs(n)
          signal *= signal * weight
          weight = Math.min(1, Math.max(0, signal * RIDGE_GAIN))
          sum += signal * amplitude
        }
        amplitude *= persistence
        frequency *= lacunarity
      }
      field[sz * width + sx] = sum
    }
  }
  return field
}

/** Two broad octaves: a warp bends the hills, it does not add detail. */
function warpNoise(simplex: (x: number, y: number) => number, x: number, y: number): number {
  return simplex(x, y) + 0.5 * simplex(x * 2 + 17.3, y * 2 + 5.9)
}

/** Lowers the field towards the borders, through a rounded square that touches every edge. */
function sink(field: Float32Array, width: number, height: number, falloff: number): void {
  for (let sz = 0; sz < height; sz++) {
    const v = height > 1 ? (2 * sz) / (height - 1) - 1 : 0
    for (let sx = 0; sx < width; sx++) {
      const u = width > 1 ? (2 * sx) / (width - 1) - 1 : 0
      const distance = Math.sqrt(Math.sqrt(u ** 4 + v ** 4))
      const edge = smoothstep(FALLOFF_START, 1, distance)
      field[sz * width + sx] *= 1 - falloff * edge
    }
  }
}

/** Flat steps joined by short smooth risers, over a field already in [0, 1]. */
function terrace(field: Float32Array, steps: number): void {
  for (let at = 0; at < field.length; at++) {
    const level = field[at] * steps
    const floor = Math.floor(level)
    const rise = smoothstep(1 - TERRACE_RISE, 1, level - floor)
    field[at] = Math.min(1, (floor + rise) / steps)
  }
}

// Droplet erosion after Hans Beyer's model, for heights in [0, 1] over a few hundred cells.
const DROPLET_LIFETIME = 30
const DROPLET_INERTIA = 0.05
const DROPLET_CAPACITY = 4
const DROPLET_MIN_CAPACITY = 0.01
const DROPLET_EROSION = 0.3
const DROPLET_DEPOSITION = 0.3
const DROPLET_EVAPORATION = 0.01
const DROPLET_GRAVITY = 4
/** Cells a droplet carves around itself: a point carve leaves single-cell feathers. */
const DROPLET_RADIUS = 3
/** One droplet per this many cells and pass. */
const DROPLET_SPACING = 6
/** Steepest stable slope for thermal erosion, in heights per grid extent. */
const THERMAL_SLOPE = 6
const THERMAL_RATE = 0.2

type Brush = { dx: Int32Array; dz: Int32Array; weight: Float64Array }

/** Each pass rains droplets that carve and deposit, then lets over-steep slopes slump. */
function erode(field: Float32Array, width: number, height: number, passes: number, seed: number) {
  if (width < 2 || height < 2) return
  // A stream of its own: the noise draws stay the same whether erosion is on or not.
  const random = createRandom(seed ^ 0x5bd1e995).next
  const droplets = Math.ceil((width * height) / DROPLET_SPACING)
  const talus = THERMAL_SLOPE / Math.max(width - 1, height - 1)
  const brush = brushOf(DROPLET_RADIUS)
  const moved = new Float32Array(field.length)
  for (let pass = 0; pass < passes; pass++) {
    for (let drop = 0; drop < droplets; drop++) {
      rain(field, width, height, brush, random() * (width - 1), random() * (height - 1))
    }
    slump(field, moved, width, height, talus)
    // Water leaving the map takes its sediment along and would sink the outlets without end.
    for (let at = 0; at < field.length; at++) field[at] = Math.min(1, Math.max(0, field[at]))
  }
}

/** Cone weights over a disc, summing to 1. */
function brushOf(radius: number): Brush {
  const dx: number[] = []
  const dz: number[] = []
  const weight: number[] = []
  for (let z = -radius; z <= radius; z++) {
    for (let x = -radius; x <= radius; x++) {
      const distance = Math.hypot(x, z)
      if (distance >= radius) continue
      dx.push(x)
      dz.push(z)
      weight.push(1 - distance / radius)
    }
  }
  const total = weight.reduce((sum, one) => sum + one, 0)
  return {
    dx: Int32Array.from(dx),
    dz: Int32Array.from(dz),
    weight: Float64Array.from(weight, one => one / total),
  }
}

function rain(
  field: Float32Array,
  width: number,
  height: number,
  brush: Brush,
  startX: number,
  startZ: number,
) {
  let x = startX
  let z = startZ
  let dx = 0
  let dz = 0
  let speed = 1
  let water = 1
  let sediment = 0
  for (let step = 0; step < DROPLET_LIFETIME; step++) {
    const cx = Math.floor(x)
    const cz = Math.floor(z)
    const fx = x - cx
    const fz = z - cz
    const at = cz * width + cx
    const h00 = field[at]
    const h10 = field[at + 1]
    const h01 = field[at + width]
    const h11 = field[at + width + 1]
    const here =
      h00 * (1 - fx) * (1 - fz) + h10 * fx * (1 - fz) + h01 * (1 - fx) * fz + h11 * fx * fz
    const gradX = (h10 - h00) * (1 - fz) + (h11 - h01) * fz
    const gradZ = (h01 - h00) * (1 - fx) + (h11 - h10) * fx

    dx = dx * DROPLET_INERTIA - gradX * (1 - DROPLET_INERTIA)
    dz = dz * DROPLET_INERTIA - gradZ * (1 - DROPLET_INERTIA)
    const length = Math.hypot(dx, dz)
    if (length < 1e-12) return
    dx /= length
    dz /= length
    const nextX = x + dx
    const nextZ = z + dz
    if (nextX < 0 || nextZ < 0 || nextX >= width - 1 || nextZ >= height - 1) return

    const drop = bilinear(field, width, nextX, nextZ) - here
    const capacity = Math.max(-drop * speed * water * DROPLET_CAPACITY, DROPLET_MIN_CAPACITY)
    if (drop > 0 || sediment > capacity) {
      // Uphill it fills the pit behind it; downhill it sheds what it can no longer carry.
      const deposit =
        drop > 0 ? Math.min(drop, sediment) : (sediment - capacity) * DROPLET_DEPOSITION
      sediment -= deposit
      field[at] += deposit * (1 - fx) * (1 - fz)
      field[at + 1] += deposit * fx * (1 - fz)
      field[at + width] += deposit * (1 - fx) * fz
      field[at + width + 1] += deposit * fx * fz
    } else {
      // Never deeper than the drop ahead, so a droplet cannot dig a hole.
      const removed = Math.min((capacity - sediment) * DROPLET_EROSION, -drop)
      for (let k = 0; k < brush.weight.length; k++) {
        const bx = cx + brush.dx[k]
        const bz = cz + brush.dz[k]
        if (bx < 0 || bz < 0 || bx >= width || bz >= height) continue
        const cell = bz * width + bx
        const carved = removed * brush.weight[k]
        field[cell] -= carved
        sediment += carved
      }
    }

    speed = Math.sqrt(Math.max(0, speed * speed - drop * DROPLET_GRAVITY))
    water *= 1 - DROPLET_EVAPORATION
    x = nextX
    z = nextZ
  }
}

/** Moves material from each cell to its lower neighbours beyond the talus slope, all at once. */
function slump(
  field: Float32Array,
  moved: Float32Array,
  width: number,
  height: number,
  talus: number,
) {
  moved.fill(0)
  for (let sz = 0; sz < height; sz++) {
    for (let sx = 0; sx < width; sx++) {
      const at = sz * width + sx
      if (sx + 1 < width) exchange(field, moved, at, at + 1, talus)
      if (sz + 1 < height) exchange(field, moved, at, at + width, talus)
    }
  }
  for (let at = 0; at < field.length; at++) field[at] += moved[at]
}

function exchange(field: Float32Array, moved: Float32Array, a: number, b: number, talus: number) {
  const difference = field[a] - field[b]
  const excess = Math.abs(difference) - talus
  if (excess <= 0) return
  const amount = excess * THERMAL_RATE * Math.sign(difference)
  moved[a] -= amount
  moved[b] += amount
}

function bilinear(field: Float32Array, width: number, x: number, z: number): number {
  const cx = Math.floor(x)
  const cz = Math.floor(z)
  const fx = x - cx
  const fz = z - cz
  const at = cz * width + cx
  return (
    field[at] * (1 - fx) * (1 - fz) +
    field[at + 1] * fx * (1 - fz) +
    field[at + width] * (1 - fx) * fz +
    field[at + width + 1] * fx * fz
  )
}

function normalise(field: Float32Array): void {
  let min = Infinity
  let max = -Infinity
  for (let at = 0; at < field.length; at++) {
    if (field[at] < min) min = field[at]
    if (field[at] > max) max = field[at]
  }
  const range = max - min
  if (!(range > 1e-12)) {
    field.fill(0)
    return
  }
  for (let at = 0; at < field.length; at++) field[at] = (field[at] - min) / range
}

function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = Math.min(1, Math.max(0, (value - edge0) / (edge1 - edge0)))
  return t * t * (3 - 2 * t)
}

const SKEW = 0.5 * (Math.sqrt(3) - 1)
const UNSKEW = (3 - Math.sqrt(3)) / 6

/**
 * 2D simplex noise over a seeded permutation, with 256 evenly spread unit gradients, so the
 * hills have no favourite direction. Periodic every 256 lattice cells.
 */
function simplexOf(random: () => number): (x: number, y: number) => number {
  const order = Uint8Array.from({ length: 256 }, (_, at) => at)
  for (let at = 255; at > 0; at--) {
    const other = Math.floor(random() * (at + 1))
    const held = order[at]
    order[at] = order[other]
    order[other] = held
  }
  const perm = new Uint8Array(512)
  for (let at = 0; at < 512; at++) perm[at] = order[at & 255]
  const gradX = new Float64Array(256)
  const gradY = new Float64Array(256)
  for (let at = 0; at < 256; at++) {
    gradX[at] = Math.cos((at * 2 * Math.PI) / 256)
    gradY[at] = Math.sin((at * 2 * Math.PI) / 256)
  }

  return (x, y) => {
    const skew = (x + y) * SKEW
    const i = Math.floor(x + skew)
    const j = Math.floor(y + skew)
    const unskew = (i + j) * UNSKEW
    const x0 = x - i + unskew
    const y0 = y - j + unskew
    const i1 = x0 > y0 ? 1 : 0
    const j1 = 1 - i1
    const x1 = x0 - i1 + UNSKEW
    const y1 = y0 - j1 + UNSKEW
    const x2 = x0 - 1 + 2 * UNSKEW
    const y2 = y0 - 1 + 2 * UNSKEW
    const ii = i & 255
    const jj = j & 255

    let sum = 0
    let t = 0.5 - x0 * x0 - y0 * y0
    if (t > 0) {
      const g = perm[ii + perm[jj]]
      t *= t
      sum += t * t * (gradX[g] * x0 + gradY[g] * y0)
    }
    t = 0.5 - x1 * x1 - y1 * y1
    if (t > 0) {
      const g = perm[ii + i1 + perm[jj + j1]]
      t *= t
      sum += t * t * (gradX[g] * x1 + gradY[g] * y1)
    }
    t = 0.5 - x2 * x2 - y2 * y2
    if (t > 0) {
      const g = perm[ii + 1 + perm[jj + 1]]
      t *= t
      sum += t * t * (gradX[g] * x2 + gradY[g] * y2)
    }
    return sum * SIMPLEX_SCALE
  }
}
