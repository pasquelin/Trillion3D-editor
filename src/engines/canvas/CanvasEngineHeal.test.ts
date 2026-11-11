// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { describe, expect, it, vi } from 'vitest'
import { DEFAULT_BRUSH } from './brush'
import { DEFAULT_CANVAS, IDENTITY, pixelLayer } from './canvasState'
import {
  canvasGpu,
  dabBy,
  drag,
  mounted,
  nextFrame,
  overlayRecorder,
  padlocked,
  press,
  readsAndWrites,
  regionsRead,
  release,
  reworkShown,
  sourceFrom,
  stacked,
  strokeBy,
  texturesFromHere,
  writesOf,
  boundAt,
  WHITE_SOURCE,
} from './canvasEngineTest-fixtures'
import { PixelPatches } from './PixelPatches'
import { REPLACING } from './strokeBlends'

/**
 * The healing brush and the spot healing brush against the Pixi double: what each dab reads, where
 * its source lies, how its pass is aimed, what it writes and what it frees, and where they are
 * refused — never what lands on a real GPU, which the GPU bench measures.
 */

/** The repair's pass, as the double builds it: what it was given and what each dab wrote. */
type HealPass = {
  clipToViewport?: boolean
  blendMode?: string
  options?: { gl?: { fragment?: string } }
  resources: {
    uTip?: unknown
    uOld?: unknown
    uSource?: unknown
    weighUniforms?: {
      uniforms: { uTipFrame: number[]; uOldFrame: number[]; uWeight: number; uStraight: number }
    }
    healUniforms?: {
      uniforms: {
        uSourceFrame: number[]
        uSourceBox: number[]
        uReadBox: number[]
        uCentre: number[]
        uRing: number
        uSamples: number
        uAhead: number[]
        uLight: number
      }
    }
  }
}

/** The spot healing brush's two passes: its choice of a patch, and the patch laid. */
type SpotPass = {
  blendMode?: string
  options?: { gl?: { fragment?: string }; resources?: { uScores?: unknown } }
  resources: {
    uSurface?: unknown
    scoreUniforms?: {
      uniforms: {
        uSurfaceSize: number[]
        uPatches: Float32Array
        uCentre: number[]
        uRing: number
        uScoreSamples: number
        uAhead: number[]
        uUsable: number
      }
    }
    placeUniforms?: {
      uniforms: {
        uSurfaceSize: number[]
        uPatches: Float32Array
        uCorner: number[]
        uWidth: number
      }
    }
  }
}

/**
 * The latest stroke's pass holding `group` — the repair's, the spot healing brush's choice's or its
 * patch's — and the sprite it is drawn over.
 */
function passOf<Pass extends { resources: object }>(group: string) {
  for (const sprite of [...canvasGpu().sprites].reverse()) {
    // `as`: the double's filters are the plain objects `Filter.from` built, holding what was
    // written.
    const [pass] = sprite.filters as Pass[]
    if (pass && group in pass.resources) return { sprite, pass }
  }
  return null
}

/** The pass the dabs are healed through. */
const healPass = () => passOf<HealPass>('healUniforms')?.pass

/** The spot healing brush's pass holding `group`, and the sprite it is drawn over. */
const spotPass = (group: 'scoreUniforms' | 'placeUniforms') => passOf<SpotPass>(group)

/** How many times, from here on, the passes over `sprite` were drawn. */
const drawsOf = (sprite: unknown) =>
  canvasGpu().passes.filter(pass => pass.container === sprite).length

/** `record` run at each write of the surface from here on, after what ran there already. */
function onWrite(record: () => void): void {
  const before = canvasGpu().drawing
  canvasGpu().drawing = target => {
    before?.(target)
    if (target === 0) record()
  }
}

/**
 * Each write of the surface from here on, as the passes stood when it drew: the patches the spot
 * healing brush was last scored for, a bit a patch — none for the healing brush, which takes none
 * — and the way ahead, whose arc of the ring the repair leaves out.
 */
function waysLaid(): { usable: number | null; ahead: number[] }[] {
  const ways: { usable: number | null; ahead: number[] }[] = []
  onWrite(() => {
    const ahead = healPass()?.resources.healUniforms?.uniforms.uAhead
    const usable = spotPass('scoreUniforms')?.pass.resources.scoreUniforms?.uniforms.uUsable
    if (ahead) ways.push({ usable: usable ?? null, ahead })
  })
  return ways
}

/** Where each write of the surface from here on read its ring from: its read's corner. */
function readsLaid(): number[][] {
  const reads: number[][] = []
  onWrite(() => {
    const box = healPass()?.resources.healUniforms?.uniforms.uReadBox
    if (box) reads.push([(box[0] ?? 0) - 0.5, (box[1] ?? 0) - 0.5])
  })
  return reads
}

/** How far from the dab's own read the healing brush read its source, last. */
function sourceShift(): { x: number; y: number } {
  const [read, source] = regionsRead(0)
  if (!read || !source) throw new Error('no source read')
  return { x: source.x - read.x, y: source.y - read.y }
}

/** A dab's way along a stroke drawn to the right, and none. */
const RIGHT = [1, 0]
const NONE = [0, 0]

/**
 * The patches a dab well inside the picture may take: all eight at the press, which has no way;
 * along a stroke drawn to the right, all but the one ahead — the first, east — the one behind
 * lying over what the stroke has healed.
 */
const EVERY_PATCH = 0b11111111
const BUT_AHEAD = 0b11111110

describe('the healing brush', () => {
  it('takes its source from an ⌥-click, which paints nothing', async () => {
    const { host, patches } = await mounted(DEFAULT_CANVAS, 'heal')
    const textures = texturesFromHere()

    sourceFrom(host)

    expect(patches).toEqual([])
    expect(canvasGpu().painted).toEqual([])
    expect(textures).toEqual([])
  })

  it('paints nothing without a source, and says so', async () => {
    const { host, patches, pressesRefused } = await mounted(DEFAULT_CANVAS, 'heal')
    const textures = texturesFromHere()

    strokeBy(host, [100, 100], [140, 100])

    expect(patches).toEqual([])
    expect(textures).toEqual([])
    expect(pressesRefused).toEqual(['sourceUnset'])
  })

  // Photoshop's two share their clone source: set with one, it serves the other.
  it('shares its source and alignment with the clone stamp', async () => {
    const { engine, host } = await mounted(DEFAULT_CANVAS, 'clone')
    sourceFrom(host)
    dabBy(host, 100, 100)

    engine.setTool('heal')
    texturesFromHere()
    dabBy(host, 140, 160)

    // The clone stamp's offset, 200 across and 100 down, kept: the source read 200, 100 away.
    expect(sourceShift()).toEqual({ x: 200, y: 100 })
  })

  it('reads its ring and its source at each dab, then writes the dab’s box alone, once', async () => {
    const { host, patches } = await mounted(DEFAULT_CANVAS, 'heal')
    sourceFrom(host)
    const textures = texturesFromHere()
    const touched = vi.spyOn(PixelPatches.prototype, 'touch')

    dabBy(host, 100, 100)

    // A 24 px brush, hardness 0.8: its tip reaches 16 from the centre, its ring 17 — read with two
    // pixels for the sampler, from 81 — and its source 200, 100 away, in whole pixels.
    const [read, source] = regionsRead(0)
    expect(read).toMatchObject({ x: 81, y: 81 })
    expect(source).toMatchObject({ x: 281, y: 181 })
    expect(read?.into).not.toBe(source?.into)
    const into = textures.find(texture => texture.id === read?.into)
    expect(into).toMatchObject({ width: 38, height: 38 })
    // Only the dab's own box is written, and photographed for the undo.
    expect(touched.mock.calls.map(([rect]) => rect)).toEqual([
      { x: 84, y: 84, width: 32, height: 32 },
    ])
    touched.mockRestore()
    const [write] = writesOf()
    expect(write?.drawn[0]?.frame).toEqual({ x: 3, y: 3, width: 32, height: 32 })
    expect(reworkShown()).toMatchObject({ matrix: { tx: 84, ty: 84 } })
    expect(readsAndWrites()).toEqual(['read', 'read', 'write'])
    expect(patches).toHaveLength(1)
  })

  // Its repair held to bytes' range there would cut the sky's light at 1.
  it('keeps a float picture’s light past 1 in what it heals', async () => {
    const { host } = await mounted({ ...DEFAULT_CANVAS, depth: 'float' }, 'heal')
    sourceFrom(host)

    dabBy(host, 100, 100)

    expect(healPass()?.resources.healUniforms?.uniforms.uLight).toBe(1)
  })

  it('aims its pass at the dab: its tip, its ring, its read and its source, at full strength', async () => {
    const { host } = await mounted(DEFAULT_CANVAS, 'heal')
    sourceFrom(host)
    const textures = texturesFromHere()

    dabBy(host, 100, 100)

    const pass = healPass()
    const [read, source] = regionsRead(0)
    const reading = textures.find(texture => texture.id === read?.into)
    const sourcing = textures.find(texture => texture.id === source?.into)
    if (!pass || !reading || !sourcing) throw new Error('no dab')
    expect(pass.blendMode).toBe(REPLACING)
    expect(pass.clipToViewport).toBe(false)
    expect(pass.options?.gl?.fragment).toMatch(/^#version 300 es\n/)
    expect(boundAt(pass).uOld).toBe(reading.source)
    expect(boundAt(pass).uSource).toBe(sourcing.source)
    // Let go of once drawn, Pixi's white bound instead: a tip or a read destroyed while a pass
    // still holds it is one Pixi warns of.
    const { uTip, uOld, uSource } = pass.resources
    expect([uTip, uOld, uSource]).toEqual([WHITE_SOURCE, WHITE_SOURCE, WHITE_SOURCE])
    expect(pass.resources.weighUniforms?.uniforms).toMatchObject({
      uTipFrame: [84, 84, 1 / 32, 1 / 32],
      uOldFrame: [81, 81, 1 / reading.width, 1 / reading.height],
      uWeight: 1,
      uStraight: 0,
    })
    // The ring, a sample a pixel round it; the source read at the dab's own place, moved by the
    // offset; every read held to the read's texel centres.
    expect(pass.resources.healUniforms?.uniforms).toMatchObject({
      uCentre: [100, 100],
      uRing: 17,
      uSamples: Math.ceil(2 * Math.PI * 17),
      uAhead: NONE,
      uSourceFrame: [81, 81, 1 / sourcing.width, 1 / sourcing.height],
      uReadBox: [81.5, 81.5, 118.5, 118.5],
      uLight: 0,
    })
    // Read, never chosen: no pass of the spot healing brush's.
    expect(spotPass('scoreUniforms')).toBeNull()
  })

  it('heals dab by dab along a stroke, each reading what the one before healed', async () => {
    const { host, patches } = await mounted(DEFAULT_CANVAS, 'heal')
    sourceFrom(host)
    texturesFromHere()

    strokeBy(host, [100, 100], [136, 100])

    // The press and a dab every 6 pixels, the press again as the stroke ends: each reads its ring,
    // then its source, then writes.
    expect(readsAndWrites()).toEqual(
      Array.from({ length: 8 }, () => ['read', 'read', 'write']).flat(),
    )
    expect(regionsRead(0).map(read => read.x)).toEqual([
      81, 281, 87, 287, 93, 293, 99, 299, 105, 305, 111, 311, 117, 317, 81, 281,
    ])
    expect(patches).toHaveLength(1)
  })

  // A stroke follows its flaw: the ring ahead of a dab still holds it, unhealed — the last dab's
  // too, where a stroke stops short of the flaw's end. The press read the flaw ahead of it and
  // laid its tone at the start of every stroke: it is healed again once the dabs after it have
  // healed what lay there, its whole ring read.
  it('leaves out the ring ahead along a stroke, and heals its press again whole', async () => {
    const { host } = await mounted(DEFAULT_CANVAS, 'heal')
    sourceFrom(host)
    texturesFromHere()
    const ways = waysLaid()

    strokeBy(host, [100, 100], [136, 100])

    expect(ways).toEqual([
      { usable: null, ahead: NONE },
      ...Array.from({ length: 6 }, () => ({ usable: null, ahead: RIGHT })),
      { usable: null, ahead: NONE },
    ])
    expect(regionsRead(0).at(-2)).toMatchObject({ x: 81, y: 81 })
  })

  // Its offset along the stroke, shorter than it, the brush read again what its own dabs had laid,
  // their edges with it: an arc every offset. The undo's photographs hold the press.
  it('takes its source as the press found it, never what the stroke laid there', async () => {
    const { host } = await mounted(DEFAULT_CANVAS, 'heal')
    sourceFrom(host, 70, 100)
    const textures = texturesFromHere()

    strokeBy(host, [100, 100], [124, 100])

    // The reads of the surface, each laid over by the photographs then: the ring's never, the
    // source's once the stroke has written the tile it lies in — the press's could find none.
    const reads = canvasGpu().passes.filter(pass => pass.drawn.length === 2)
    const pressed = reads.map(pass => pass.drawn[1])
    expect(pressed.map(layer => layer?.inner.length)).toEqual([0, 0, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1])
    // The photograph of the tile written, laid where it lies against the source's read.
    const photograph = textures.find(texture => texture.width === 512 && texture.height === 512)
    const [shown] = pressed[3]?.inner ?? []
    expect(shown?.shows).toBe(photograph?.id)
    const [, there] = regionsRead(0).slice(2)
    expect(shown).toMatchObject({ x: -(there?.x ?? 0), y: -(there?.y ?? 0) })
  })

  it('heals a click once, with no way', async () => {
    const { host } = await mounted(DEFAULT_CANVAS, 'heal')
    sourceFrom(host)
    texturesFromHere()
    const ways = waysLaid()

    dabBy(host, 100, 100)

    expect(ways).toEqual([{ usable: null, ahead: NONE }])
  })

  it('crosshairs its source, then the point it reads while the hand strokes', async () => {
    const { corners } = overlayRecorder()
    const { host } = await mounted(DEFAULT_CANVAS, 'heal')

    sourceFrom(host)
    await nextFrame()
    const atSource = [...corners]
    corners.length = 0
    press(host, 100, 100)
    drag(host, 140, 100)
    await nextFrame()
    const stroking = [...corners]
    release(140, 100)

    expect(atSource).toEqual(
      expect.arrayContaining([
        [294, 200],
        [306, 200],
      ]),
    )
    expect(stroking).toEqual(
      expect.arrayContaining([
        [334, 200],
        [346, 200],
      ]),
    )
  })

  // Dusting a picture a click at a time made and let go of its passes at every click.
  it('keeps its pass and what it read into for the next stroke, and lets the pass go with the engine', async () => {
    const { engine, host } = await mounted(DEFAULT_CANVAS, 'heal')
    sourceFrom(host)
    const textures = texturesFromHere()
    const freed = canvasGpu().filtersDestroyed

    strokeBy(host, [100, 100], [140, 100])
    const pass = healPass()
    const read = new Set(regionsRead(0).map(drawn => drawn.into))
    dabBy(host, 300, 300)

    expect(healPass()).toBe(pass)
    expect(canvasGpu().filtersDestroyed).toBe(freed)
    expect(read.size).toBe(2)
    expect(textures.filter(texture => read.has(texture.id)).some(t => t.destroyed)).toBe(false)
    engine.dispose()
    expect(canvasGpu().filtersDestroyed).toBeGreaterThan(freed)
  })

  // A stroke kept is settled however it ends: the dab it starts with is the one it is seen by.
  it('heals its press again when the tool changes mid-stroke, as at a release', async () => {
    const { engine, host } = await mounted(DEFAULT_CANVAS, 'heal')
    sourceFrom(host)
    texturesFromHere()
    const ways = waysLaid()

    press(host, 100, 100)
    drag(host, 136, 100)
    engine.setTool('brush')

    expect(ways.at(-1)).toEqual({ usable: null, ahead: NONE })
    expect(ways).toHaveLength(8)
  })

  // Read past the surface's edge, the source was held to that edge — its last row smeared, striped
  // — or found nothing at all, and healed with no grain. Its first dab's read must lie on it.
  it('refuses a source whose first read leaves the layer’s pixels, by call', async () => {
    const { engine, patches } = await mounted(DEFAULT_CANVAS, 'move')
    const textures = texturesFromHere()
    const brush = { ...DEFAULT_BRUSH, size: 24, hardness: 0.8 }
    const heal = (source: { x: number; y: number }) =>
      engine.healAlong([{ x: 100, y: 100 }], source, brush)

    // The first dab reads from 81 to 119, 38 wide: its source there must lie from 0 to 1024.
    expect(heal({ x: 18, y: 100 })).toBe('sourceOff')
    expect(heal({ x: 1006, y: 100 })).toBe('sourceOff')
    expect(textures).toEqual([])
    expect(heal({ x: 19, y: 100 })).toBeNull()
    expect(heal({ x: 1005, y: 100 })).toBeNull()
    expect(patches).toHaveLength(2)
  })

  // Read where the stroke reads it: on the layer's own surface, through its place. A layer moved
  // off the picture's frame has its pixels where that frame does not say.
  it('reads the source on the layer’s own surface, and tells the hand when it lies off it', async () => {
    const moved = stacked([
      { ...pixelLayer('layer-1', 'Background'), transform: { ...IDENTITY, x: 500 } },
    ])
    const { engine, host, patches, pressesRefused } = await mounted(moved, 'heal')

    // The layer's pixels from 500 across: a source at 300 finds none of them; one at 1400, past
    // the picture, lies on them.
    const at = [{ x: 600, y: 200 }]
    expect(engine.healAlong(at, { x: 300, y: 200 }, DEFAULT_BRUSH)).toBe('sourceOff')
    expect(engine.healAlong(at, { x: 1400, y: 200 }, DEFAULT_BRUSH)).toBeNull()
    expect(patches).toHaveLength(1)

    // By hand: told, and nothing laid.
    sourceFrom(host, 300, 200)
    strokeBy(host, [600, 200], [640, 200])
    expect(pressesRefused).toEqual(['sourceOff'])
    expect(patches).toHaveLength(1)
  })

  it('heals the mask’s greys when the mask is painted, and writes there', async () => {
    const masked = stacked([
      { ...pixelLayer('layer-1', 'Background'), mask: { enabled: true, linked: true } },
    ])
    const { engine, host } = await mounted(masked, 'heal')
    engine.setPaintTarget('mask')
    sourceFrom(host)
    texturesFromHere()

    strokeBy(host, [100, 100], [140, 100])

    // The layer's texture is built first, its mask second: the reads are of the mask.
    expect(regionsRead(1).length).toBeGreaterThan(0)
    expect(regionsRead(0)).toEqual([])
    expect(canvasGpu().painted).toContain(1)
    expect(canvasGpu().painted).not.toContain(0)
  })

  it('stops at the selection’s edge', async () => {
    const { engine, host } = await mounted(DEFAULT_CANVAS, 'heal')
    engine.setSelection({ kind: 'rect', rect: { x: 0, y: 0, width: 200, height: 200 } })
    sourceFrom(host)
    texturesFromHere()

    strokeBy(host, [100, 100], [140, 100])

    const sprites = new Set<unknown>(canvasGpu().sprites)
    const stencilled = canvasGpu().containers.filter(
      container => container.mask !== null && !sprites.has(container),
    )
    expect(stencilled.length).toBeGreaterThan(0)
  })

  it('lays nothing on a padlocked layer, by hand or by call', async () => {
    const { engine, host, patches } = await mounted(padlocked(), 'heal')
    sourceFrom(host)
    const textures = texturesFromHere()

    strokeBy(host, [100, 100], [140, 100])
    const refusal = engine.healAlong([{ x: 10, y: 10 }], { x: 50, y: 50 }, DEFAULT_BRUSH)

    expect(refusal).toBe('paintLocked')
    expect(patches).toEqual([])
    expect(textures).toEqual([])
  })

  // The layer's own refusal first: a source set there would only meet the padlock.
  it('asks for no source on a padlocked layer', async () => {
    const { host, pressesRefused } = await mounted(padlocked(), 'heal')

    strokeBy(host, [100, 100], [140, 100])

    expect(pressesRefused).toEqual([])
  })
})

describe('the spot healing brush', () => {
  it('heals a click with no source: its ring and its patch read in one pass, then written', async () => {
    const { host, patches, pressesRefused } = await mounted(DEFAULT_CANVAS, 'spotHeal')
    const textures = texturesFromHere()
    const touched = vi.spyOn(PixelPatches.prototype, 'touch')

    dabBy(host, 100, 100)

    // Its ring of 17 and two pixels for the sampler, from 81, and its patch beside: 76 by 38. The
    // surface is read by that pass itself, never copied first.
    const placing = spotPass('placeUniforms')
    const laid = canvasGpu().passes.find(pass => pass.container === placing?.sprite)
    expect(placing?.sprite.size).toEqual({ width: 76, height: 38 })
    expect(placing?.pass.resources.placeUniforms?.uniforms).toMatchObject({
      uCorner: [81, 81],
      uWidth: 38,
    })
    const reading = textures.find(texture => texture.id === laid?.target)
    expect(reading).toMatchObject({ width: 76, height: 38 })
    const heal = healPass()
    expect(heal && boundAt(heal).uOld).toBe(reading?.source)
    expect(regionsRead(0)).toEqual([])
    expect(touched.mock.calls.map(([rect]) => rect)).toEqual([
      { x: 84, y: 84, width: 32, height: 32 },
    ])
    touched.mockRestore()
    expect(readsAndWrites()).toEqual(['write'])
    expect(patches).toHaveLength(1)
    expect(pressesRefused).toEqual([])
  })

  // The choice, once — a pixel a patch — rather than eight patches weighed again at every pixel of
  // the repair.
  it('scores its patches into a row, then lays the best beside its read for the repair', async () => {
    const { host } = await mounted(DEFAULT_CANVAS, 'spotHeal')
    const textures = texturesFromHere()

    dabBy(host, 100, 100)

    const scoring = spotPass('scoreUniforms')
    const placing = spotPass('placeUniforms')
    const heal = healPass()
    if (!scoring || !placing || !heal) throw new Error('no dab')
    const { passes } = canvasGpu()
    const drawn = (sprite: unknown) => passes.findIndex(pass => pass.container === sprite)
    const row = textures.find(texture => texture.id === passes[drawn(scoring.sprite)]?.target)
    const reading = textures.find(texture => texture.id === passes[drawn(placing.sprite)]?.target)
    if (!row || !reading) throw new Error('nothing drawn')
    // The scores first, the patch next, both before the write; each laid in place of what was.
    expect(drawn(scoring.sprite)).toBeLessThan(drawn(placing.sprite))
    expect(drawn(placing.sprite)).toBeLessThan(passes.findIndex(pass => pass.target === 0))
    expect(row).toMatchObject({ width: 8, height: 1 })
    expect(scoring.sprite.size).toEqual({ width: 8, height: 1 })
    for (const { pass } of [scoring, placing]) {
      expect(pass.blendMode).toBe(REPLACING)
      expect(pass.options?.gl?.fragment).toMatch(/^#version 300 es\n/)
    }
    expect(placing.pass.options?.resources?.uScores).toBe(row.source)
    // Its patch lies past the read, 38 to the right, as if it lay in the read's place.
    expect(boundAt(heal).uSource).toBe(reading.source)
    expect(heal.resources.healUniforms?.uniforms).toMatchObject({
      uSourceFrame: [43, 81, 1 / 76, 1 / 38],
      uSourceBox: [81.5, 81.5, 118.5, 118.5],
      uReadBox: [81.5, 81.5, 118.5, 118.5],
    })
  })

  it('weighs eight patches around the dab on the surface itself, its ring read finer when larger', async () => {
    const { engine, host } = await mounted(DEFAULT_CANVAS, 'spotHeal')
    texturesFromHere()

    dabBy(host, 100, 100)

    const scored = spotPass('scoreUniforms')?.pass.resources
    const placed = spotPass('placeUniforms')?.pass.resources
    // The eight points of the compass, 36 away, in whole pixels — the cosine of three quarters of
    // a turn rounding to −0 — and a point of the ring every two pixels, 32 at the fewest.
    const compass = [36, 0, 25, 25, 0, 36, -25, 25, -36, 0, -25, -25, -0, -36, 25, -25]
    expect(scored?.scoreUniforms?.uniforms).toMatchObject({
      uSurfaceSize: [1024, 1024],
      uCentre: [100, 100],
      uRing: 17,
      uScoreSamples: Math.ceil(Math.PI * 17),
      uAhead: NONE,
    })
    expect(scored?.scoreUniforms?.uniforms.uUsable).toBe(EVERY_PATCH)
    expect([...(scored?.scoreUniforms?.uniforms.uPatches ?? [])]).toEqual(compass)
    expect(placed?.placeUniforms?.uniforms.uSurfaceSize).toEqual([1024, 1024])
    expect([...(placed?.placeUniforms?.uniforms.uPatches ?? [])]).toEqual(compass)
    // The surface they read is the layer's, built first.
    const scoring = spotPass('scoreUniforms')?.pass
    expect(scoring && boundAt(scoring).uSurface).toEqual(expect.objectContaining({ id: 0 }))
    expect(scoring?.resources.uSurface).toEqual(WHITE_SOURCE)

    engine.spotHealAlong([{ x: 500, y: 500 }], { ...DEFAULT_BRUSH, size: 500, hardness: 1 })
    expect(spotPass('scoreUniforms')?.pass.resources.scoreUniforms?.uniforms.uScoreSamples).toBe(
      256,
    )
  })

  it('cuts its read to the surface at an edge, and takes no patch whose ring leaves it', async () => {
    const { engine } = await mounted(DEFAULT_CANVAS, 'move')
    texturesFromHere()

    expect(engine.spotHealAlong([{ x: 4, y: 4 }], DEFAULT_BRUSH)).toBeNull()

    expect(spotPass('placeUniforms')?.pass.resources.placeUniforms?.uniforms).toMatchObject({
      uCorner: [0, 0],
      uWidth: 23,
    })
    expect(healPass()?.resources.healUniforms?.uniforms.uReadBox).toEqual([0.5, 0.5, 22.5, 22.5])
    // A ring of 17 round a patch: only the one 25 across and 25 down stays on the surface.
    const usable = spotPass('scoreUniforms')?.pass.resources.scoreUniforms?.uniforms.uUsable
    expect(usable).toBe(0b10)
  })

  it('heals each dab of a stroke after the one before, its press again', async () => {
    const { host, patches } = await mounted(DEFAULT_CANVAS, 'spotHeal')
    texturesFromHere()
    const reads = readsLaid()

    strokeBy(host, [100, 100], [136, 100])

    expect(readsAndWrites()).toEqual(Array.from({ length: 8 }, () => 'write'))
    expect(reads.map(([x]) => x)).toEqual([81, 87, 93, 99, 105, 111, 117, 81])
    expect(patches).toHaveLength(1)
  })

  // Along a scratch, the patch whose ring matched best lay on the scratch ahead, and copied it
  // back. The press knew no way: it is healed again once the stroke has one, taking none ahead.
  it('takes no patch ahead on the stroke’s way, the press’s included, healed again at the end', async () => {
    const { host } = await mounted(DEFAULT_CANVAS, 'spotHeal')
    texturesFromHere()
    const ways = waysLaid()

    strokeBy(host, [100, 100], [136, 100])

    const way = { usable: BUT_AHEAD, ahead: RIGHT }
    expect(ways).toEqual([
      { usable: EVERY_PATCH, ahead: NONE },
      ...Array.from({ length: 6 }, () => way),
      { usable: BUT_AHEAD, ahead: NONE },
    ])
  })

  // A patch taken anew at each dab left a faint arc where it met the last dab's. The press knows
  // no way, the dab after it does: scored at both, and again only where the patches it may take
  // change — along an edge, as their rings come onto the picture.
  it('keeps its patch for the stroke, scored again only where the patches it may take change', async () => {
    const { engine, host } = await mounted(DEFAULT_CANVAS, 'spotHeal')
    texturesFromHere()

    strokeBy(host, [100, 100], [136, 100])
    const scored = spotPass('scoreUniforms')?.sprite
    // The press, the dab after it; never the five after, nor the press healed again.
    expect(drawsOf(scored)).toBe(2)

    const ways = waysLaid()
    engine.spotHealAlong(
      [
        { x: 100, y: 20 },
        { x: 100, y: 80 },
      ],
      DEFAULT_BRUSH,
    )
    const masks = ways.map(way => way.usable)
    const changes = masks.filter((mask, at) => at > 1 && mask !== masks[at - 1]).length
    // The press, the dab after it, and each change along the edge — the press healed again among
    // them: its patches, nearer the edge, are not those the stroke last scored for.
    expect(drawsOf(scored)).toBe(2 + 2 + changes)
    expect(changes).toBeGreaterThan(1)
    expect(masks.at(-1)).not.toBe(masks.at(-2))
  })

  it('keeps its three passes and its row for the next stroke, and lets them go with the engine', async () => {
    const { engine, host } = await mounted(DEFAULT_CANVAS, 'spotHeal')
    const textures = texturesFromHere()
    const freed = canvasGpu().filtersDestroyed

    strokeBy(host, [100, 100], [140, 100])
    dabBy(host, 300, 300)

    const rows = textures.filter(texture => texture.height === 1)
    expect(canvasGpu().filtersDestroyed).toBe(freed)
    expect(rows.map(row => [row.width, row.destroyed])).toEqual([[8, false]])
    engine.dispose()
    expect(canvasGpu().filtersDestroyed).toBeGreaterThanOrEqual(freed + 3)
    expect(rows.map(row => row.destroyed)).toEqual([true])
  })

  it('draws no crosshair: it has no source', async () => {
    const { corners } = overlayRecorder()
    const { engine, host } = await mounted(DEFAULT_CANVAS, 'clone')
    sourceFrom(host)
    engine.setTool('spotHeal')
    corners.length = 0

    press(host, 100, 100)
    drag(host, 140, 100)
    await nextFrame()
    release(140, 100)

    expect(corners).not.toEqual(expect.arrayContaining([[334, 200]]))
  })
})

describe('a healing stroke laid by call', () => {
  const LINE = [
    { x: 100, y: 100 },
    { x: 200, y: 100 },
  ]

  it('takes the first point’s detail from the source given, as one history entry', async () => {
    const { engine, patches } = await mounted(DEFAULT_CANVAS, 'move')
    texturesFromHere()

    expect(engine.healAlong([{ x: 100, y: 100 }], { x: 150.4, y: 300.6 }, DEFAULT_BRUSH)).toBeNull()

    // 50, 201 away: whole pixels, the source never resampled.
    expect(sourceShift()).toEqual({ x: 50, y: 201 })
    expect(patches).toHaveLength(1)
  })

  // Read past the surface, the source holds nothing: laid with the detail beside it, the repair
  // showed a seam along the surface's edge. It reads that edge again instead.
  // A dab after the first may run off with its source: it reads the surface's edge again there.
  it('reads its source no further than the surface, its edge read again past it', async () => {
    const { engine } = await mounted(DEFAULT_CANVAS, 'move')
    texturesFromHere()
    const boxes: number[][][] = []
    onWrite(() => {
      const uniforms = healPass()?.resources.healUniforms?.uniforms
      if (uniforms) boxes.push([uniforms.uReadBox, uniforms.uSourceBox])
    })

    const line = [
      { x: 980, y: 500 },
      { x: 1010, y: 500 },
    ]
    expect(engine.healAlong(line, { x: 990, y: 500 }, DEFAULT_BRUSH)).toBeNull()

    // The dab at 1010: its ring's read, from 991 to the surface's edge; its source 10 further, of
    // which 23 pixels lie on the surface.
    expect(boxes).toContainEqual([
      [991.5, 481.5, 1023.5, 518.5],
      [991.5, 481.5, 1013.5, 518.5],
    ])
  })

  it('heals its first dab again once laid, as the hand’s release does', async () => {
    const { engine } = await mounted(DEFAULT_CANVAS, 'move')
    texturesFromHere()
    const ways = waysLaid()

    const reads = readsLaid()
    engine.spotHealAlong(LINE, DEFAULT_BRUSH)

    // A dab every 6 pixels from 100 to 200, then the first again, whole.
    expect(ways).toHaveLength(17 + 1)
    expect(ways.slice(-2)).toEqual([
      { usable: BUT_AHEAD, ahead: RIGHT },
      { usable: BUT_AHEAD, ahead: NONE },
    ])
    expect(reads.at(-1)).toEqual([81, 81])
  })

  // A long stroke by call comes in several: the last dab of each still leaves out its ring ahead,
  // where the next call goes on along the flaw — healed again whole, it laid the flaw's tone there.
  it('heals each call’s press again, never its last dab: a stroke split in calls shows no seam', async () => {
    const { engine } = await mounted(DEFAULT_CANVAS, 'move')
    texturesFromHere()
    const ways = waysLaid()

    engine.healAlong(LINE, { x: 100, y: 300 }, DEFAULT_BRUSH)
    engine.healAlong(
      [
        { x: 200, y: 100 },
        { x: 300, y: 100 },
      ],
      { x: 200, y: 300 },
      DEFAULT_BRUSH,
    )

    const call = [
      { usable: null, ahead: NONE },
      ...Array.from({ length: 16 }, () => ({ usable: null, ahead: RIGHT })),
      { usable: null, ahead: NONE },
    ]
    expect(ways).toEqual([...call, ...call])
    const presses = regionsRead(0).filter((_, at) => at % 2 === 0)
    expect(presses.map(read => read.x)).toEqual([
      ...Array.from({ length: 17 }, (_, at) => 81 + 6 * at),
      81,
      ...Array.from({ length: 17 }, (_, at) => 181 + 6 * at),
      181,
    ])
  })

  // A dab that threw ends the stroke, its recording closed — but unsettled: settling then could
  // throw in turn, and hide the error that broke the stroke. The screen is drawn all the same.
  it('settles no stroke whose dab threw: that error is told, and the screen drawn', async () => {
    const { engine } = await mounted(DEFAULT_CANVAS, 'move')
    texturesFromHere()
    const ways = waysLaid()
    let written = 0
    const touched = vi.spyOn(PixelPatches.prototype, 'touch').mockImplementation(() => {
      written += 1
      if (written === 3) throw new Error('the third dab broke')
    })
    const frames = canvasGpu().screen.length

    expect(() => engine.healAlong(LINE, { x: 100, y: 300 }, DEFAULT_BRUSH)).toThrow(
      'the third dab broke',
    )
    touched.mockRestore()

    expect(ways).toHaveLength(2)
    expect(canvasGpu().screen.length).toBeGreaterThan(frames)
    // Ended: the next stroke opens.
    expect(engine.spotHealAlong(LINE, DEFAULT_BRUSH)).toBeNull()
  })

  it('leaves the hand’s source unset, and its tool armed', async () => {
    const { engine, host, pressesRefused, patches } = await mounted(DEFAULT_CANVAS, 'heal')

    engine.healAlong(LINE, { x: 150, y: 300 }, DEFAULT_BRUSH)
    engine.spotHealAlong(LINE, DEFAULT_BRUSH)
    strokeBy(host, [300, 300], [320, 300])

    expect(pressesRefused).toEqual(['sourceUnset'])
    expect(patches).toHaveLength(2)
  })

  it('writes on the layer it names, not the armed one', async () => {
    const state = stacked([pixelLayer('below', 'Below'), pixelLayer('above', 'Above')])
    const { engine } = await mounted({ ...state, activeLayerId: 'above' }, 'move')
    canvasGpu().painted = []

    engine.healAlong(LINE, { x: 150, y: 300 }, DEFAULT_BRUSH, 'below')
    engine.spotHealAlong(LINE, DEFAULT_BRUSH, 'below')

    // `below` is built first: texture 0.
    expect(canvasGpu().painted).toContain(0)
    expect(canvasGpu().painted).not.toContain(1)
  })

  it('says a stroke is under way in its tab, and a padlock', async () => {
    const { engine, host } = await mounted()
    press(host, 300, 300)

    expect(engine.healAlong(LINE, { x: 0, y: 0 }, DEFAULT_BRUSH)).toBe('paintBusy')
    expect(engine.spotHealAlong(LINE, DEFAULT_BRUSH)).toBe('paintBusy')
    release(300, 300)
    const locked = await mounted(padlocked(), 'move')
    expect(locked.engine.spotHealAlong(LINE, DEFAULT_BRUSH)).toBe('paintLocked')
  })
})
