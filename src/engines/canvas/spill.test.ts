import { RendererType, type Renderer, type RenderTexture } from 'pixi.js'
import { describe, expect, it, vi } from 'vitest'
import { enterPage, heldInPage, leavePage, roomInPage, spillBudgetFor, spillsOn } from './spill'

const MIB = 1024 * 1024

describe('what the keeps moved off the card may hold in the page', () => {
  it('takes a quarter of what the device says it has, never more than a gibibyte', () => {
    expect(spillBudgetFor(8)).toBe(1024 * MIB)
    expect(spillBudgetFor(4)).toBe(1024 * MIB)
    expect(spillBudgetFor(2)).toBe(512 * MIB)
    expect(spillBudgetFor(0.25)).toBe(64 * MIB)
  })

  // Safari and Firefox do not say: six crops of a 2048² picture of five layers still fit.
  it('takes half a gibibyte where the browser does not say', () => {
    expect(spillBudgetFor(undefined)).toBe(512 * MIB)
  })
})

describe('a copy read into the page', () => {
  /** A renderer of `type` whose read hands back `pixels` at its own size — all the read asks. */
  const reading = (type: RendererType, pixels: number[]) =>
    // A double of the two members the read touches: a whole renderer has hundreds.
    ({
      type,
      extract: { pixels: () => ({ pixels: new Uint8ClampedArray(pixels), width: 2, height: 1 }) },
    }) as unknown as Renderer
  // A double: the read hands the texture on and is sized by its own answer, never by the texture —
  // which, to show it, is given another size here.
  const texture = { width: 4096, height: 4096 } as RenderTexture

  it('keeps WebGL’s bytes as the card holds them, at the size they were read at', () => {
    const held = heldInPage(reading(RendererType.WEBGL, [128, 0, 0, 128, 1, 2, 3, 4]), texture)

    expect([...held.pixels]).toEqual([128, 0, 0, 128, 1, 2, 3, 4])
    expect([held.width, held.height]).toEqual([2, 1])
  })

  // Pixi reads a WebGPU texture through a canvas of another format, which can come back blank.
  it('leaves the card on WebGL alone', () => {
    expect(spillsOn(reading(RendererType.WEBGL, []))).toBe(true)
    expect(spillsOn(reading(RendererType.WEBGPU, []))).toBe(false)
  })
})

describe('the page’s one pool, every picture together', () => {
  /** A keep held in the page whose picture, told to let it go, does: the pool counts it no more. */
  const held = (order: number, bytes: number) => {
    const lose = vi.fn(() => leavePage(order))
    enterPage(order, bytes, lose)
    return lose
  }

  it('makes room by letting the oldest step go first, whatever its picture', () => {
    const lost = [held(1, 200 * MIB), held(2, 200 * MIB)]

    expect(roomInPage({ order: 3, bytes: 200 * MIB })).toBe(true)

    expect(lost.map(one => one.mock.calls.length)).toEqual([1, 0])
    leavePage(2)
  })

  // Strictly the oldest: a small old keep does not stay while a newer, larger one goes.
  it('lets every older one go past the first that does not fit', () => {
    const lost = [held(1, 10 * MIB), held(2, 300 * MIB)]

    expect(roomInPage({ order: 3, bytes: 300 * MIB })).toBe(true)

    expect(lost.map(one => one.mock.calls.length)).toEqual([1, 1])
  })

  // The history stops at a keep heavier than the whole budget: what is older is never reached
  // again, and what another picture holds is not pushed out for it.
  it('lets no keep heavier than the budget in, and pushes nothing out for it', () => {
    const lost = held(1, 100 * MIB)

    expect(roomInPage({ order: 3, bytes: 600 * MIB })).toBe(false)

    expect(lost).not.toHaveBeenCalled()
    leavePage(1)
  })

  // Older than what fills the page, it cannot enter: the keep older still, which the cut passes
  // too, stays — it went, before, for a keep that never came in.
  it('pushes nothing out for a keep older than what fills the page', () => {
    const lost = [held(1, 100 * MIB), held(5, 300 * MIB)]

    expect(roomInPage({ order: 3, bytes: 300 * MIB })).toBe(false)

    expect(lost.map(one => one.mock.calls.length)).toEqual([0, 0])
    leavePage(1)
    leavePage(5)
  })
})
