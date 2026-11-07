import { describe, expect, it } from 'vitest'
import type { ReliefSculpt, TerrainEditLayer } from '@/model/world'
import type { HeightmapSamples } from '@/shared/domain/heightmap'
import {
  applyReliefSculpt,
  overlayDeltaReader,
  reliefReader,
  withPackedChunks,
  type ReliefExtent,
  type ReliefSculptOperation,
} from '@/shared/domain/relief'
import { FALLOFF_SHAPES, falloffWeight } from './brushFalloff'
import { fastReliefReader } from '@/shared/domain/reliefFastRead'
import { createDeltaStore, createSculptField, type SculptField } from './sculptField'
import { gizmoFrame } from './pasteFrame'
import type { Clip, PasteGizmo } from './region'
import {
  clayDab,
  detailSmoothDab,
  eraseDab,
  erosionDab,
  flattenDab,
  flattenGoalAt,
  hydroDab,
  mirrorOn,
  noiseDab,
  paintMaskDab,
  pasteOn,
  raiseDab,
  rampOn,
  smoothDab,
  type Dab,
} from './sculptTools'
import { DEFAULT_SCULPT_SETTINGS, type SculptSettings } from './sculptSettings'
import { SPLINE_STRIDE, splineCurve, splineOn, type SplineShape } from './sculptSpline'

const SIZE = 65
const GRAIN = 16
const EXTENT: ReliefExtent = {
  origin: { x: -16, z: -16 },
  size: { x: 32, z: 32 },
  elevation: { min: 0, max: 10 },
}

/** A hilly base, the same on every run. */
function hills(): HeightmapSamples {
  const values = new Float32Array(SIZE * SIZE)
  for (let z = 0; z < SIZE; z++)
    for (let x = 0; x < SIZE; x++)
      values[z * SIZE + x] =
        0.4 + 0.2 * Math.sin(x / 5) * Math.cos(z / 7) + 0.001 * ((x * 7 + z * 13) % 5)
  return { width: SIZE, height: SIZE, values }
}

/** An edit layer sculpted by the studio's own raise, so the stored chunks have its shape. */
function sculpted(samples: HeightmapSamples, x: number, z: number, amount: number): ReliefSculpt {
  return applyReliefSculpt(
    samples,
    EXTENT,
    undefined,
    { kind: 'raiseDisk', disk: { x, z, radius: 6 }, amount, falloff: 0.5 },
    GRAIN,
  )
}

function edit(id: string, patch: Partial<TerrainEditLayer>): TerrainEditLayer {
  return { id, name: id, enabled: true, locked: false, alpha: 1, ...patch }
}

const fieldOf = (samples: HeightmapSamples, others: TerrainEditLayer[], armed: TerrainEditLayer) =>
  createSculptField({ samples, extent: EXTENT, grain: GRAIN, others, armed })

/** Every sample of an edit's packed deltas, read the studio's way. */
function deltasOf(samples: HeightmapSamples, sculpt: ReliefSculpt | undefined): number[] {
  const read = overlayDeltaReader(samples, GRAIN, sculpt)
  const out: number[] = []
  for (let z = 0; z < SIZE; z++) for (let x = 0; x < SIZE; x++) out.push(read(x, z))
  return out
}

/** The field's armed deltas once committed onto `start`, the way a stroke lands in the level. */
const committed = (field: SculptField, start: ReliefSculpt | undefined) =>
  withPackedChunks(start, field.deltas.take())

const DAB: Dab = { x: 2, z: -3, radius: 7, amount: 0.3, falloff: 0.4, shape: 'linear' }
const PATH: readonly [number, number][] = [
  [2, -3],
  [3.5, -2],
  [5, -1],
  [0, 0],
  [-15.9, -15.9],
  [16, 0],
]

describe('the fast reader', () => {
  it('reads exactly what the studio’s reader reads, masks and alphas included', () => {
    const samples = hills()
    const edits = [
      edit('a', { sculpt: sculpted(samples, 0, 0, 0.2), alpha: 0.7 }),
      edit('b', {
        sculpt: sculpted(samples, 5, 5, -0.1),
        mask: { kind: 'painted', weights: sculpted(samples, 4, 4, 0.8) },
      }),
      edit('c', {
        sculpt: sculpted(samples, -5, 3, 0.3),
        mask: { kind: 'height', min: 3, max: 5 },
      }),
      edit('d', {
        sculpt: sculpted(samples, 8, -8, 0.3),
        mask: { kind: 'slope', min: 5, max: 40 },
      }),
      edit('e', { sculpt: sculpted(samples, 1, 1, 0.5), enabled: false }),
    ]
    const slow = reliefReader(samples, GRAIN, edits, EXTENT)
    const fast = fastReliefReader(samples, GRAIN, edits, EXTENT)
    for (let z = 0; z < SIZE; z++)
      for (let x = 0; x < SIZE; x++) expect(fast(x, z)).toBe(slow(x, z))
  })
})

describe('the studio’s brushes on the field', () => {
  const studio = (
    samples: HeightmapSamples,
    others: TerrainEditLayer[],
    armed: TerrainEditLayer,
    operation: (x: number, z: number) => ReliefSculptOperation,
  ) => {
    let sculpt = armed.sculpt
    for (const [x, z] of PATH)
      sculpt = applyReliefSculpt(
        samples,
        EXTENT,
        sculpt,
        operation(x, z),
        GRAIN,
        undefined,
        others,
        {
          alpha: armed.alpha,
          mask: armed.mask,
        },
      )
    return sculpt
  }

  it('raise, smooth and flatten leave the deltas the studio leaves, dab for dab', () => {
    const samples = hills()
    const others = [edit('o', { sculpt: sculpted(samples, 3, 3, 0.15) })]
    const armed = edit('armed', { sculpt: sculpted(samples, -3, -2, 0.1), alpha: 0.8 })
    const disk = (x: number, z: number) => ({ x, z, radius: DAB.radius })
    const base = { amount: DAB.amount, falloff: DAB.falloff }
    const cases: [
      string,
      (field: SculptField, x: number, z: number) => void,
      (x: number, z: number) => ReliefSculptOperation,
    ][] = [
      [
        'raise',
        (f, x, z) => raiseDab(f, { ...DAB, x, z }, 1),
        (x, z) => ({ kind: 'raiseDisk', disk: disk(x, z), ...base }),
      ],
      [
        'lower',
        (f, x, z) => raiseDab(f, { ...DAB, x, z }, -1),
        (x, z) => ({ kind: 'raiseDisk', disk: disk(x, z), ...base, amount: -base.amount }),
      ],
      [
        'smooth',
        (f, x, z) => smoothDab(f, { ...DAB, x, z }, 1),
        (x, z) => ({ kind: 'smooth', disk: disk(x, z), ...base }),
      ],
      [
        'flatten',
        (f, x, z) => flattenDab(f, { ...DAB, x, z }, { target: 0.55 }, DEFAULT_SCULPT_SETTINGS),
        (x, z) => ({ kind: 'flatten', disk: disk(x, z), ...base, target: 0.55 }),
      ],
    ]
    for (const [, ours, theirs] of cases) {
      const field = fieldOf(samples, others, armed)
      for (const [x, z] of PATH) ours(field, x, z)
      const expected = deltasOf(samples, studio(samples, others, armed, theirs))
      const got = deltasOf(samples, committed(field, armed.sculpt))
      expect(got.length).toBe(expected.length)
      for (let at = 0; at < got.length; at++) expect(got[at]).toBeCloseTo(expected[at] ?? 0, 6)
    }
  })

  it('paints a mask towards the intensity, and Shift takes it back to nothing', () => {
    const samples = hills()
    const weights = sculpted(samples, 0, 0, 0.6)
    const store = createDeltaStore(SIZE, SIZE, GRAIN, weights)
    const field: SculptField = { ...fieldOf(samples, [], edit('m', {})), deltas: store }
    paintMaskDab(field, { ...DAB, x: 0, z: 0, falloff: 0 }, false)
    let painted = withPackedChunks(weights, store.take())
    const studioPaint = applyReliefSculpt(
      samples,
      EXTENT,
      weights,
      {
        kind: 'paintMask',
        disk: { x: 0, z: 0, radius: DAB.radius },
        amount: DAB.amount,
        falloff: 0,
      },
      GRAIN,
    )
    expect(deltasOf(samples, painted)).toEqual(deltasOf(samples, studioPaint))
    paintMaskDab(field, { ...DAB, x: 0, z: 0, falloff: 0, amount: 1 }, true)
    painted = withPackedChunks(painted, store.take())
    expect(overlayDeltaReader(samples, GRAIN, painted)(32, 32)).toBe(0)
  })
})

describe('the delta store', () => {
  it('writes a border sample into both chunks that hold it, and reads it from its owner', () => {
    const store = createDeltaStore(SIZE, SIZE, GRAIN, undefined)
    store.add(16, 16, 0.5)
    const chunks = store.take()
    expect(chunks.map(chunk => `${chunk.column}:${chunk.row}`).sort()).toEqual([
      '0:0',
      '0:1',
      '1:0',
      '1:1',
    ])
    const samples = hills()
    expect(overlayDeltaReader(samples, GRAIN, { chunks })(16, 16)).toBe(0.5)
    expect(store.take()).toEqual([])
  })
})

describe('the brushes', () => {
  const flat = (): HeightmapSamples => ({
    width: SIZE,
    height: SIZE,
    values: new Float32Array(SIZE * SIZE).fill(0.5),
  })

  it('fades by each of the four falloffs: full inside, none past the radius', () => {
    for (const shape of FALLOFF_SHAPES) {
      expect(falloffWeight(1, 10, 0.5, shape)).toBe(1)
      expect(falloffWeight(10.01, 10, 0.5, shape)).toBe(0)
    }
    expect(falloffWeight(7.5, 10, 0.5, 'linear')).toBeCloseTo(0.5)
    expect(falloffWeight(7.5, 10, 0.5, 'smooth')).toBeCloseTo(0.5)
    expect(falloffWeight(6, 10, 0.5, 'spherical')).toBeGreaterThan(
      falloffWeight(6, 10, 0.5, 'linear'),
    )
    expect(falloffWeight(6, 10, 0.5, 'tip')).toBeLessThan(falloffWeight(6, 10, 0.5, 'linear'))
  })

  it('erases the armed layer’s own sculpt and nothing else', () => {
    const samples = hills()
    const armed = edit('armed', { sculpt: sculpted(samples, 0, 0, 0.3) })
    const field = fieldOf(samples, [], armed)
    const before = field.read(32, 32)
    eraseDab(field, { ...DAB, x: 0, z: 0, falloff: 0, amount: 1 })
    expect(field.deltas.at(32, 32)).toBe(0)
    expect(field.read(32, 32)).toBeCloseTo(before - 0.3, 5)
  })

  it('builds a flat top with the clay brush where Sculpt builds a mound', () => {
    const field = fieldOf(flat(), [], edit('armed', {}))
    for (let pass = 0; pass < 4; pass++) clayDab(field, { ...DAB, x: 0, z: 0, falloff: 0.2 }, 1)
    const centre = field.read(32, 32)
    const offCentre = field.read(36, 32)
    expect(centre).toBeGreaterThan(0.5)
    expect(Math.abs(centre - offCentre)).toBeLessThan(1e-4)
  })

  it('cuts terraces and snaps to the nearest interval', () => {
    const field = fieldOf(hills(), [], edit('armed', {}))
    const settings: SculptSettings = {
      ...DEFAULT_SCULPT_SETTINGS,
      flattenMode: 'interval',
      terraceInterval: 2,
    }
    flattenDab(field, { ...DAB, x: 0, z: 0, falloff: 0, amount: 1 }, { target: 0.33 }, settings)
    // 3.3 m snaps to 4 m: sample 0.4 on a 10 m span.
    expect(field.read(32, 32)).toBeCloseTo(0.4, 5)
  })

  it('flattens only below the target in raise mode', () => {
    const field = fieldOf(hills(), [], edit('armed', {}))
    const before: number[] = []
    for (let x = 18; x < 46; x++) before.push(field.read(x, 32))
    const raise: SculptSettings = { ...DEFAULT_SCULPT_SETTINGS, flattenMode: 'raise' }
    flattenDab(field, { ...DAB, x: 0, z: 0, falloff: 0, amount: 1 }, { target: 0.45 }, raise)
    before.forEach((height, at) => {
      const now = field.read(18 + at, 32)
      expect(now).toBeGreaterThanOrEqual(height - 1e-6)
    })
  })

  it('picks the slope under the first dab for a slope flatten', () => {
    const field = fieldOf(hills(), [], edit('armed', {}))
    const goal = flattenGoalAt(field, 0, 0)
    expect(goal.plane?.ny).toBeGreaterThan(0)
    expect(goal.target).toBeCloseTo(field.read(32, 32), 6)
  })

  it('lays the same noise twice on the same samples, and add mode only raises', () => {
    const settings: SculptSettings = {
      ...DEFAULT_SCULPT_SETTINGS,
      noiseMode: 'add',
      noiseScale: 16,
    }
    const a = fieldOf(flat(), [], edit('armed', {}))
    const b = fieldOf(flat(), [], edit('armed', {}))
    noiseDab(a, { ...DAB, x: 0, z: 0 }, settings)
    noiseDab(b, { ...DAB, x: 0, z: 0 }, settings)
    let moved = 0
    for (let z = 20; z < 45; z++)
      for (let x = 20; x < 45; x++) {
        expect(a.read(x, z)).toBe(b.read(x, z))
        expect(a.read(x, z)).toBeGreaterThanOrEqual(0.5)
        if (a.read(x, z) > 0.5) moved++
      }
    expect(moved).toBeGreaterThan(0)
  })

  it('wears a cliff down with thermal erosion, keeping the soil it moves', () => {
    const samples = flat()
    for (let z = 0; z < SIZE; z++)
      for (let x = 33; x < SIZE; x++) samples.values[z * SIZE + x] = 0.9
    const field = fieldOf(samples, [], edit('armed', {}))
    const sum = () => {
      let total = 0
      for (let z = 22; z <= 42; z++) for (let x = 22; x <= 42; x++) total += field.read(x, z)
      return total
    }
    const before = sum()
    const settings: SculptSettings = {
      ...DEFAULT_SCULPT_SETTINGS,
      erosionNoiseMode: 'both',
      erosionNoiseScale: 1,
    }
    erosionDab(field, { ...DAB, x: 0.5, z: 0, radius: 4, falloff: 0, amount: 1 }, settings)
    expect(field.read(33, 32)).toBeLessThan(0.9)
    expect(field.read(32, 32)).toBeGreaterThan(0.5)
    expect(sum()).toBeCloseTo(before, 2)
  })

  it('carves with hydro erosion where the rain runs', () => {
    const field = fieldOf(hills(), [], edit('armed', {}))
    hydroDab(
      field,
      { ...DAB, x: 0, z: 0, radius: 6, falloff: 0, amount: 1 },
      {
        ...DEFAULT_SCULPT_SETTINGS,
        hydroRainMode: 'positive',
      },
    )
    let changed = 0
    for (let z = 20; z < 45; z++)
      for (let x = 20; x < 45; x++) if (field.deltas.at(x, z) !== 0) changed++
    expect(changed).toBeGreaterThan(0)
  })

  /** A control point 4 m across with 2 m of side falloff. */
  const node = (x: number, z: number, y: number) => ({ x, z, y, width: 4, sideFalloff: 2 })

  it('runs a spline through every control point', () => {
    const points = [node(-10, 0, 2), node(0, 6, 5), node(10, 0, 8)]
    const curve = splineCurve(points, 0.5)
    const stride = SPLINE_STRIDE
    const passes = (point: (typeof points)[number]) =>
      Array.from({ length: curve.length / stride }, (_, i) => i).some(
        i =>
          Math.abs((curve[i * stride] ?? 0) - point.x) < 1e-9 &&
          Math.abs((curve[i * stride + 1] ?? 0) - point.z) < 1e-9 &&
          Math.abs((curve[i * stride + 2] ?? 0) - point.y) < 1e-9,
      )
    expect(points.every(passes)).toBe(true)
  })

  it('eases each point’s width into the next one’s along a cosine', () => {
    const curve = splineCurve([node(-10, 0, 0), { ...node(10, 0, 0), width: 12 }], 1)
    const halfAt = (x: number) => {
      for (let i = 0; i < curve.length; i += SPLINE_STRIDE)
        if (Math.abs((curve[i] ?? 0) - x) < 1e-6) return curve[i + 4] ?? 0
      return NaN
    }
    expect(halfAt(-10)).toBeCloseTo(2, 6)
    expect(halfAt(0)).toBeCloseTo(4, 6)
    expect(halfAt(10)).toBeCloseTo(6, 6)
    // A quarter of the way, the cosine has eased only 15 % of the way.
    expect(halfAt(-5)).toBeCloseTo(2 + 4 * (0.5 - 0.5 * Math.cos(Math.PI / 4)), 6)
  })

  it('widens the road where a control point is wider', () => {
    const field = fieldOf(flat(), [], edit('armed', {}))
    const road: SplineShape = { endFalloff: 0, raise: true, lower: true }
    splineOn(
      field,
      [
        { ...node(-10, 0, 8), width: 2, sideFalloff: 0 },
        { ...node(10, 0, 8), width: 14 },
      ],
      road,
    )
    // 4 m aside: off the narrow end of the road, on its wide end.
    expect(field.read(12, 40)).toBe(0.5)
    expect(field.read(52, 40)).toBeCloseTo(0.8, 4)
  })

  it('levels a spline’s road to the curve, blended over its sides and past its ends', () => {
    const field = fieldOf(flat(), [], edit('armed', {}))
    const road: SplineShape = { endFalloff: 4, raise: true, lower: true }
    const moved = splineOn(field, [node(-10, 0, 2), node(0, 0, 5), node(10, 0, 8)], road)
    expect(moved).toBeGreaterThan(0)
    // x 5 m is sample 42; 6.5 m high on the road is 0.65 of the 10 m span.
    expect(field.read(42, 32)).toBeCloseTo(0.65, 4)
    // 3 m aside, half-way through the side falloff: half-way back to the flat ground.
    expect(field.read(42, 38)).toBeCloseTo(0.575, 4)
    expect(field.read(42, 42)).toBe(0.5)
    // 2 m past the last point, half-way through the end falloff, towards its 8 m.
    expect(field.read(56, 32)).toBeCloseTo(0.65, 4)
    expect(field.read(62, 32)).toBe(0.5)
  })

  it('only cuts a river laid with raise off, and moves nothing with lower off too', () => {
    const river = [node(-10, 0, 2), node(10, 0, 2)]
    const shape: SplineShape = { endFalloff: 0, raise: false, lower: true }
    const cut = fieldOf(flat(), [], edit('armed', {}))
    expect(splineOn(cut, river, shape)).toBeGreaterThan(0)
    expect(cut.read(32, 32)).toBeCloseTo(0.2, 4)
    const above = river.map(point => ({ ...point, y: 8 }))
    const kept = fieldOf(flat(), [], edit('armed', {}))
    expect(splineOn(kept, above, shape)).toBe(0)
    expect(splineOn(kept, river, { ...shape, lower: false })).toBe(0)
  })

  it('lays a ramp between its two ends, blended into the ground at its sides', () => {
    const field = fieldOf(flat(), [], edit('armed', {}))
    const moved = rampOn(field, { x: -10, z: 0, y: 2 }, { x: 10, z: 0, y: 8 }, 6, 0.4)
    expect(moved).toBeGreaterThan(0)
    // Half-way along the axis: half-way up, 5 m, which is 0.5 of a 10 m span.
    expect(field.read(32, 32)).toBeCloseTo(0.5, 2)
    expect(field.read(22, 32)).toBeCloseTo(0.35, 2)
    expect(field.read(32, 50)).toBe(0.5)
  })

  it('mirrors one half onto the other, and turns it with rotate', () => {
    const flip = fieldOf(hills(), [], edit('armed', {}))
    mirrorOn(flip, 'minusXToPlusX', 0, 0)
    const flipped: [number, number][] = [
      [40, 10],
      [60, 50],
      [33, 0],
    ]
    for (const [x, z] of flipped) expect(flip.read(x, z)).toBeCloseTo(flip.read(64 - x, z), 5)
    const turn = fieldOf(hills(), [], edit('armed', {}))
    mirrorOn(turn, 'rotateMinusZToPlusZ', 0, 2)
    const turned: [number, number][] = [
      [10, 50],
      [60, 63],
    ]
    for (const [x, z] of turned) expect(turn.read(x, z)).toBeCloseTo(turn.read(64 - x, 64 - z), 5)
  })
})

describe('the paste gizmo, Detail Smooth and layer hardness', () => {
  const level = (height = 0.5): HeightmapSamples => ({
    width: SIZE,
    height: SIZE,
    values: new Float32Array(SIZE * SIZE).fill(height),
  })

  /** A clip 5 samples wide, 3 deep, 0.5 m apart, the left column 4 m high, the rest 0. */
  const clip = (): Clip => {
    const heights = new Float32Array(15)
    for (let v = 0; v < 3; v++) heights[v * 5] = 4
    return {
      width: 5,
      height: 3,
      step: { x: 0.5, z: 0.5 },
      heights,
      weights: new Float32Array(15).fill(1),
      centre: { x: 0, z: 0 },
      low: 0,
    }
  }
  const gizmo = (patch: Partial<PasteGizmo> = {}): PasteGizmo => ({
    x: 0,
    z: 0,
    y: 0,
    yaw: 0,
    scale: { x: 1, z: 1 },
    heightScale: 1,
    ...patch,
  })

  it('lays the clip turned and stretched where the gizmo stands', () => {
    const plain = fieldOf(level(0), [], edit('armed', {}))
    // Only the high column moves the flat ground.
    expect(pasteOn(plain, clip(), gizmo(), 'both')).toBe(3)
    // The high column at clip u 0: world x -1, sample 30.
    expect(plain.read(30, 32)).toBeCloseTo(0.4, 5)
    expect(plain.read(32, 32)).toBe(0)
    // Turned a quarter: the column lies along z, at world z +1 (sample 34).
    const turned = fieldOf(level(0), [], edit('armed', {}))
    pasteOn(turned, clip(), gizmo({ yaw: 90 }), 'both')
    expect(turned.read(32, 34)).toBeCloseTo(0.4, 5)
    expect(turned.read(30, 32)).toBe(0)
    // Stretched twice along x, raised 1 m and its bumps halved.
    const stretched = fieldOf(level(0), [], edit('armed', {}))
    pasteOn(stretched, clip(), gizmo({ scale: { x: 2, z: 1 }, y: 1, heightScale: 0.5 }), 'both')
    expect(stretched.read(28, 32)).toBeCloseTo(0.3, 5)
    expect(stretched.read(29, 32)).toBeCloseTo(0.2, 5)
    expect(stretched.read(32, 32)).toBeCloseTo(0.1, 5)
  })

  it('maps the gizmo’s frame both ways', () => {
    const frame = gizmoFrame(clip(), gizmo({ x: 3, z: -2, yaw: 30, scale: { x: 1.5, z: -1 } }))
    const world = frame.toWorld(1, 2)
    const back = frame.toClip(world.x, world.z)
    expect(back.u).toBeCloseTo(1, 9)
    expect(back.v).toBeCloseTo(2, 9)
  })

  it('smooths the grain and keeps the large form with Detail Smooth', () => {
    const samples = level(0.5)
    for (let z = 0; z < SIZE; z++)
      for (let x = 0; x < SIZE; x++)
        samples.values[z * SIZE + x] = 0.5 + 0.1 * Math.sin(x / 10) + ((x + z) % 2 ? 0.02 : -0.02)
    const field = fieldOf(samples, [], edit('armed', {}))
    const bumps = () => Math.abs(field.read(32, 32) - field.read(33, 32))
    const before = bumps()
    detailSmoothDab(field, { ...DAB, x: 0, z: 0, radius: 8, falloff: 0, amount: 1 }, 0.9)
    expect(bumps()).toBeLessThan(before / 3)
    // The long wave outlives the grain.
    expect(field.read(32, 32)).toBeCloseTo(0.5 + 0.1 * Math.sin(3.2), 1)
  })

  it('erodes nothing where the ground is fully hard, with Layer hardness on', () => {
    const cliff = () => {
      const samples = level(0.5)
      for (let z = 0; z < SIZE; z++)
        for (let x = 33; x < SIZE; x++) samples.values[z * SIZE + x] = 0.9
      return fieldOf(samples, [], edit('armed', {}))
    }
    // Roughness that only raises, so a hard cliff can only stay or grow.
    const settings: SculptSettings = {
      ...DEFAULT_SCULPT_SETTINGS,
      erosionNoiseMode: 'raise',
      erosionNoiseScale: 1,
    }
    const dab = { ...DAB, x: 0.5, z: 0, radius: 4, falloff: 0, amount: 1 }
    const soft = cliff()
    erosionDab(soft, dab, settings)
    const hard = cliff()
    erosionDab(hard, dab, settings, () => 0)
    expect(soft.read(33, 32)).toBeLessThan(0.9)
    expect(hard.read(33, 32)).toBeGreaterThanOrEqual(0.9)
  })

  it('reads each sample’s Layer hardness once a dab, however many passes the erosion makes', () => {
    const asked = new Map<string, number>()
    const softness = (sx: number, sz: number) => {
      const key = `${sx}:${sz}`
      asked.set(key, (asked.get(key) ?? 0) + 1)
      return 0.5
    }
    const field = fieldOf(hills(), [], edit('armed', {}))
    const dab = { ...DAB, x: 0, z: 0, radius: 6, falloff: 0, amount: 1 }
    erosionDab(field, dab, { ...DEFAULT_SCULPT_SETTINGS, erosionIterations: 28 }, softness)
    expect(asked.size).toBeGreaterThan(0)
    expect(Math.max(...asked.values())).toBe(1)
  })

  it('filters the hydro erosion’s gullies with its Detail Smooth, on by default', () => {
    const dab = { ...DAB, x: 0, z: 0, radius: 6, falloff: 0, amount: 1 }
    const settings: SculptSettings = { ...DEFAULT_SCULPT_SETTINGS, hydroRainMode: 'positive' }
    const raw = fieldOf(hills(), [], edit('armed', {}))
    hydroDab(raw, dab, { ...settings, hydroDetail: false })
    const smooth = fieldOf(hills(), [], edit('armed', {}))
    hydroDab(smooth, dab, { ...settings, hydroDetailScale: 0.5 })
    let differs = 0
    for (let z = 22; z < 43; z++)
      for (let x = 22; x < 43; x++) if (raw.read(x, z) !== smooth.read(x, z)) differs++
    expect(differs).toBeGreaterThan(0)
  })
})
