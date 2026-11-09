// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { describe, expect, it } from 'vitest'
import {
  BRUSH_SETTINGS_BY_TOOL,
  BRUSH_SIZE,
  dabsAlong,
  dabsBetween,
  dabSpacing,
  DEFAULT_BRUSH,
  onTexelGrid,
  paintsWholePixels,
  resizedBrush,
  smoothDisc,
  spreadOf,
  wholeDisc,
  type BrushSetting,
  type BrushSettings,
} from './brush'
import type { CanvasTool } from './canvasTool'

/**
 * The table the bar hides its controls from and the engine reads its softness out of. What it
 * closes is a slider that moves nothing: the hardness under the pencil was live and draggable
 * for as long as the two sides answered the question separately.
 */
describe('which settings a tool reads', () => {
  const SETTINGS: readonly BrushSetting[] = ['size', 'hardness', 'opacity']

  it('answers for every tool of the engine, which the typecheck is what enforces', () => {
    // Named so the rules below cannot pass on a table someone emptied.
    expect(Object.keys(BRUSH_SETTINGS_BY_TOOL)).toEqual(
      expect.arrayContaining([
        'brush',
        'pencil',
        'eraser',
        'clone',
        'blur',
        'sharpen',
        'shape',
        'fill',
        'gradient',
        'picker',
        'wand',
      ]),
    )
  })

  // Its tolerance and contiguity are its own: a brush slider under it would set nothing it reads.
  it('gives the magic wand none of the brush', () => {
    expect(BRUSH_SETTINGS_BY_TOOL.wand).toEqual([])
  })

  // The brush's disc, edge included: only what it lays differs.
  it('gives the clone stamp the brush’s three', () => {
    expect(BRUSH_SETTINGS_BY_TOOL.clone).toEqual(BRUSH_SETTINGS_BY_TOOL.brush)
  })

  // The brush's disc, edge included; how hard they work is their strength, not an opacity.
  it('gives the blur and the sharpen the brush’s size and hardness, not its opacity', () => {
    expect(BRUSH_SETTINGS_BY_TOOL.blur).toEqual(['size', 'hardness'])
    expect(BRUSH_SETTINGS_BY_TOOL.sharpen).toEqual(['size', 'hardness'])
  })

  // Laid in one pass on the release: it has no footprint to size, nor an edge to soften.
  it('gives the gradient its opacity alone', () => {
    expect(BRUSH_SETTINGS_BY_TOOL.gradient).toEqual(['opacity'])
  })

  it('names only settings that exist, and never the same one twice', () => {
    for (const [tool, reads] of Object.entries(BRUSH_SETTINGS_BY_TOOL)) {
      expect(
        reads.filter(one => !SETTINGS.includes(one)),
        tool,
      ).toEqual([])
      expect(new Set(reads).size, tool).toBe(reads.length)
    }
  })

  /**
   * The one the engine asks for. `spreadOf` reads this row rather than testing the tool, so
   * a name here the engine cannot soften would feather a stroke the bar promised was hard. The
   * pen lays no dab of its own: what it offers is the brush its path is stroked with.
   */
  it('gives hardness to the brush, the clone stamp, the healing brushes, blur, sharpen and the pen’s stroke, and to nothing else', () => {
    const feathering = Object.entries(BRUSH_SETTINGS_BY_TOOL)
      .filter(([, reads]) => reads.includes('hardness'))
      .map(([tool]) => tool)

    expect(feathering).toEqual(['brush', 'clone', 'heal', 'spotHeal', 'blur', 'sharpen', 'pen'])
  })

  // A heal takes its tone from around each dab: an opacity would only bring the flaw back.
  it('gives the healing brushes the disc alone, no opacity', () => {
    expect(BRUSH_SETTINGS_BY_TOOL.heal).toEqual(['size', 'hardness'])
    expect(BRUSH_SETTINGS_BY_TOOL.spotHeal).toEqual(['size', 'hardness'])
  })

  it('gives the eraser its size, which is the one thing a stamp of white still needs', () => {
    expect(BRUSH_SETTINGS_BY_TOOL.eraser).toEqual(['size', 'opacity'])
  })

  // A tool that reads nothing is an answer; a tool missing from the table is an oversight, and
  // the typecheck is what tells them apart — `Record<CanvasTool, …>` refuses an absent row.
  it('answers for the tools that paint nothing at all', () => {
    expect(BRUSH_SETTINGS_BY_TOOL.picker).toEqual([])
    expect(BRUSH_SETTINGS_BY_TOOL.text).toEqual([])
    expect(BRUSH_SETTINGS_BY_TOOL.hand).toEqual([])
  })
})

describe('stepping the brush size', () => {
  it('grows and shrinks by a ratio, so a step feels the same at either end of the scale', () => {
    // A fixed number of pixels would crawl at 400 and leap at 4.
    expect(resizedBrush(DEFAULT_BRUSH, 'larger').size).toBe(34)
    expect(resizedBrush(DEFAULT_BRUSH, 'smaller').size).toBe(17)
  })

  it('comes back where it started after a step each way', () => {
    const grown = resizedBrush(DEFAULT_BRUSH, 'larger')

    expect(resizedBrush(grown, 'smaller').size).toBe(DEFAULT_BRUSH.size)
  })

  /**
   * The ratio rounds to a standstill at the bottom of the scale: a 1 px brush asked to grow by
   * √2 rounds back to 1, and the key would look broken exactly where the steps matter most.
   */
  it('always moves by at least one pixel', () => {
    expect(resizedBrush({ ...DEFAULT_BRUSH, size: 1 }, 'larger').size).toBe(2)
    expect(resizedBrush({ ...DEFAULT_BRUSH, size: 2 }, 'smaller').size).toBe(1)
    expect(resizedBrush({ ...DEFAULT_BRUSH, size: 3 }, 'smaller').size).toBe(2)
  })

  it('stops at both ends rather than wrapping or running away', () => {
    expect(resizedBrush({ ...DEFAULT_BRUSH, size: BRUSH_SIZE.min }, 'smaller').size).toBe(
      BRUSH_SIZE.min,
    )
    expect(resizedBrush({ ...DEFAULT_BRUSH, size: BRUSH_SIZE.max }, 'larger').size).toBe(
      BRUSH_SIZE.max,
    )
  })

  it('lands exactly on the ceiling rather than overshooting it', () => {
    const near = resizedBrush({ ...DEFAULT_BRUSH, size: BRUSH_SIZE.max - 1 }, 'larger')

    expect(near.size).toBe(BRUSH_SIZE.max)
  })

  it('leaves every other setting of the brush alone', () => {
    const tuned = { ...DEFAULT_BRUSH, hardness: 0.2, opacity: 0.5, color: 0xff0000 }
    const stepped = resizedBrush(tuned, 'larger')

    expect(stepped).toEqual({ ...tuned, size: stepped.size })
  })

  // A size that arrives from a restored session, or from a hand-edited document.
  it('drags a size from outside the scale back onto it', () => {
    expect(resizedBrush({ ...DEFAULT_BRUSH, size: 9000 }, 'larger').size).toBe(BRUSH_SIZE.max)
    expect(resizedBrush({ ...DEFAULT_BRUSH, size: 0 }, 'smaller').size).toBe(BRUSH_SIZE.min)
  })
})

describe('the brush the studio opens on', () => {
  it('sits inside its own scale', () => {
    expect(DEFAULT_BRUSH.size).toBeGreaterThanOrEqual(BRUSH_SIZE.min)
    expect(DEFAULT_BRUSH.size).toBeLessThanOrEqual(BRUSH_SIZE.max)
  })
})

/**
 * The number decides two things at once — how strong the filter is, and how far the stroke
 * reaches for the undo. A soft brush whose reach was computed from the disc alone would put back
 * everything but the fringe it had just laid down.
 */
describe('how far the edge of a dab is spread', () => {
  const brush = (hardness: number, size = 24): BrushSettings => ({
    ...DEFAULT_BRUSH,
    hardness,
    size,
  })

  it('spreads nothing at all under a fully hard edge', () => {
    expect(spreadOf('brush', brush(1))).toBe(0)
  })

  it('reaches half the radius when the edge is fully soft', () => {
    // A solid core at every setting: a full radius would leave a cloud with no mark in it.
    expect(spreadOf('brush', brush(0, 40))).toBe(10)
  })

  it('grows as the edge softens, and with the brush', () => {
    expect(spreadOf('brush', brush(0.5, 40))).toBe(5)
    expect(spreadOf('brush', brush(0.5, 80))).toBe(10)
    expect(spreadOf('brush', brush(0.25, 40))).toBe(7.5)
  })

  it('answers nothing where the answer would be too small to show', () => {
    // A 4 px brush at 0.8 would spread by 0.2 px: a whole filter pass, and no pixel moved.
    expect(spreadOf('brush', brush(0.8, 4))).toBe(0)
    expect(spreadOf('brush', brush(0, 1))).toBe(0)
  })

  /** The threshold itself, from both sides: half a pixel shows, a hair under it does not. */
  it('keeps a spread of exactly half a pixel, and drops anything under it', () => {
    // 2 px at hardness 0 spreads by exactly 0.5.
    expect(spreadOf('brush', brush(0, 2))).toBe(0.5)
    // 4 px at 0.5 spreads by 0.5 as well; a hair harder and it falls under.
    expect(spreadOf('brush', brush(0.5, 4))).toBe(0.5)
    expect(spreadOf('brush', brush(0.501, 4))).toBe(0)
  })

  it('holds a hardness read from outside the unit interval', () => {
    // A hand-edited setting is user territory. Held at both ends: below zero it would spread
    // further than the radius — a dab with no middle — and above one it would spread backwards,
    // which the floor would then hide as a zero that looks deliberate.
    expect(spreadOf('brush', brush(-1, 40))).toBe(10)
    expect(spreadOf('brush', brush(1.5, 40))).toBe(0)
    // Read unclamped, a hardness of 2 gives −10 and a hardness of 3 gives −20: distinct numbers
    // where the clamp gives one. Both must answer the same nothing.
    expect(spreadOf('brush', brush(3, 40))).toBe(spreadOf('brush', brush(2, 40)))
  })

  it('spreads the default brush a little, which is what "mostly hard" means', () => {
    const spread = spreadOf('brush', DEFAULT_BRUSH)

    expect(spread).toBeGreaterThan(0)
    expect(spread).toBeLessThan(DEFAULT_BRUSH.size / 4)
  })
})

describe('the dabs a stroke lays', () => {
  const LINE = [
    { x: 0, y: 0 },
    { x: 40, y: 0 },
  ]

  it('are one every quarter of the size, and one where the stroke starts', () => {
    expect(dabsAlong(LINE, 16)).toBe(1 + 10)
  })

  it('are never closer than a pixel', () => {
    expect(dabsAlong(LINE, 1)).toBe(1 + 40)
  })

  it('are none for a stroke with no point', () => {
    expect(dabsAlong([], 16)).toBe(0)
  })

  // A slow drag is many short moves: a dab per move laid one every pixel, and piled them up.
  it('are as many through forty moves a pixel long as through one move of forty', () => {
    const slow = Array.from({ length: 41 }, (_, x) => ({ x, y: 0 }))

    expect(dabsAlong(slow, 24)).toBe(dabsAlong(LINE, 24))
    expect(dabsAlong(LINE, 24)).toBe(1 + 6)
  })
})

describe('the dabs counted before a stroke', () => {
  /** A stroke by call, as an agent draws one: moves of every length, some shorter than a step. */
  const ZIGZAG = [
    { x: 0, y: 0 },
    { x: 37.3, y: 11.9 },
    { x: 38, y: 12.4 },
    { x: 5.5, y: 80.25 },
    { x: 5.5, y: 80.25 },
    { x: 410.7, y: 3.1 },
    { x: 411.2, y: 2.9 },
    { x: 0.3, y: 399.99 },
  ]

  /** The dabs the stroke itself lays along `points`: one at the first, then move by move. */
  function laidAlong(points: readonly { x: number; y: number }[], size: number): number {
    const step = dabSpacing(size)
    let toNext = step
    let dabs = 1
    for (let at = 1; at < points.length; at += 1) {
      const from = points[at - 1]
      const to = points[at]
      if (!from || !to) continue
      const laid = dabsBetween(from, to, step, toNext)
      dabs += laid.points.length
      toNext = laid.toNext
    }
    return dabs
  }

  // Counted without placing a dab, in closed form a move at a time: the count and the stroke read
  // one rule, so a stroke the guard lets through lays exactly what it counted.
  it.each([1, 3, 7.5, 24, 512])('are as many as the stroke lays, at a size of %s', size => {
    expect(dabsAlong(ZIGZAG, size)).toBe(laidAlong(ZIGZAG, size))
  })

  // At the schema's limits a stroke could ask for a hundred million: counting them one by one
  // built each before refusing.
  it('stop counting once past the cap', () => {
    const far = [
      { x: 0, y: 0 },
      { x: 8000, y: 0 },
      { x: 0, y: 0 },
    ]

    expect(dabsAlong(far, 1, 100)).toBe(1 + 8000)
    expect(dabsAlong(far, 1)).toBe(1 + 16000)
  })
})

describe('the dabs one move lays', () => {
  const FROM = { x: 0, y: 0 }

  it('start where what the moves before left of the step runs out, and carry what is left', () => {
    const laid = dabsBetween(FROM, { x: 10, y: 0 }, 4, 3)

    expect(laid.points).toEqual([
      { x: 3, y: 0 },
      { x: 7, y: 0 },
    ])
    expect(laid.toNext).toBe(1)
  })

  it('are none for a move shorter than what is left of the step', () => {
    const laid = dabsBetween(FROM, { x: 1, y: 0 }, 6, 4)

    expect(laid.points).toEqual([])
    expect(laid.toNext).toBe(3)
  })

  it('never wait out more than a step, after the brush was made smaller', () => {
    expect(dabsBetween(FROM, { x: 2, y: 0 }, 2, 30).points).toEqual([{ x: 2, y: 0 }])
  })

  it('lay none for a hand that did not move', () => {
    expect(dabsBetween(FROM, FROM, 4, 4)).toEqual({ points: [], toNext: 4 })
  })

  // Each where its own count of steps puts it: summed a step at a time, a long move drifted by
  // the step's rounding at every dab.
  it('lay each a whole number of steps along, however long the move', () => {
    const laid = dabsBetween(FROM, { x: 10_000.05, y: 0 }, 0.1, 0.1)

    expect(laid.points).toHaveLength(100_000)
    expect(laid.points.at(-1)?.x).toBeCloseTo(10_000, 9)
    expect(laid.toNext).toBeCloseTo(0.05, 9)
  })
})

describe('a dab of whole pixels', () => {
  const IDENTITY_MAP = { a: 1, b: 0, c: 0, d: 1 }

  /** The texels a dab of `size` paints on a surface `map` maps the document onto, as `x,y` keys. */
  const texels = (size: number, map = IDENTITY_MAP) => {
    const { width, height, runs } = wholeDisc(size / 2, map)
    const painted = runs.flatMap(run =>
      Array.from(
        { length: run.width },
        (_, at) => `${run.x + at - width / 2},${run.y - height / 2}`,
      ),
    )
    return new Set(painted)
  }

  // Photoshop's pencil: 1 is the pixel under the point, 2 a square of four, 3 a square of nine, 4
  // the sixteen of its box less the four corners, whose centres lie outside the disc.
  it.each([
    [1, 1],
    [2, 4],
    [3, 9],
    [4, 12],
  ])('paints, at %i px, the %i texels whose centre lies inside its disc', (size, count) => {
    expect(texels(size).size).toBe(count)
  })

  it('is centred on a texel when its size is odd, on a corner when it is even', () => {
    // Offsets from the centre, in texels: the corners of the texels painted.
    expect(texels(1)).toEqual(new Set(['-0.5,-0.5']))
    expect(texels(2)).toEqual(new Set(['-1,-1', '0,-1', '-1,0', '0,0']))
    expect(texels(4).has('-2,-2')).toBe(false)
    expect(texels(4).has('-2,-1')).toBe(true)
    expect(wholeDisc(0.5, IDENTITY_MAP).width % 2).toBe(1)
    expect(wholeDisc(1, IDENTITY_MAP).width % 2).toBe(0)
  })

  // A layer shown at half its size holds two texels a document pixel: the 1 px pencil paints four.
  it('counts the texels of the layer it paints on', () => {
    expect(texels(1, { a: 2, b: 0, c: 0, d: 2 }).size).toBe(4)
    expect(texels(1, { a: 0.5, b: 0, c: 0, d: 0.5 }).size).toBe(1)
  })

  it('lands on the texel under the point, a hair short of a line counting as on it', () => {
    expect(onTexelGrid(30, 3)).toBe(30.5)
    expect(onTexelGrid(30.99, 3)).toBe(30.5)
    // 150 + 100 × 0.29: the dab a stroke meant at 179.
    expect(onTexelGrid(150 + 100 * 0.29, 3)).toBe(179.5)
    expect(onTexelGrid(30.4, 4)).toBe(30)
    expect(onTexelGrid(30.6, 4)).toBe(31)
  })

  it('belongs to the pencil and the eraser, never to a tool with a hardness', () => {
    const dabbing: CanvasTool[] = ['brush', 'pencil', 'eraser', 'clone', 'blur', 'sharpen']
    expect(dabbing.filter(paintsWholePixels)).toEqual(['pencil', 'eraser'])
  })
})

describe('a hard dab', () => {
  const IDENTITY_MAP = { a: 1, b: 0, c: 0, d: 1 }

  /** The coverage `smoothDisc` gives the texel whose centre lies `dx`, `dy` from the dab's. */
  const coverageAt = (radius: number, map: typeof IDENTITY_MAP, dx: number, dy: number) => {
    const { width, height, pixels } = smoothDisc(radius, map)
    const at = ((dy + height / 2 - 0.5) * width + (dx + width / 2 - 0.5)) * 4
    return [...pixels.slice(at, at + 4)]
  }

  /** The row through the centre, outwards from it: the coverage of each texel. */
  const rowOut = (radius: number, map: typeof IDENTITY_MAP) => {
    const { width } = smoothDisc(radius, map)
    return Array.from({ length: width / 2 }, (_, at) => coverageAt(radius, map, at + 0.5, 0.5)[3])
  }

  it('covers its middle whole, premultiplied white', () => {
    expect(coverageAt(10, IDENTITY_MAP, 0.5, 0.5)).toEqual([255, 255, 255, 255])
    // 10.12 from the centre, an eighth of a texel outside the circle: three eighths covered.
    expect(coverageAt(10, IDENTITY_MAP, 9.5, 3.5)[3]).toBe(96)
  })

  // Traced on the GPU, every texel of the edge came out whole or empty: no antialiasing at all.
  it.each([
    ['as it is', IDENTITY_MAP],
    ['shown at half its size', { a: 2, b: 0, c: 0, d: 2 }],
  ])('fades over one texel of the layer %s, never more', (_, map) => {
    const row = rowOut(10, map)
    const partial = row.filter(value => value !== undefined && value > 0 && value < 255)
    expect(partial).toHaveLength(1)
    expect(row).toEqual([...row].sort((a, b) => (b ?? 0) - (a ?? 0)))
  })
})
