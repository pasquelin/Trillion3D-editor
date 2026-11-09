import { type Renderer, RendererType, type RenderTexture } from 'pixi.js'
import { copyOf } from './canvasEngineSupport2'
import { textureOfPixels } from './surfaceFormat'

/**
 * A surface's copy moved off the card into the page's memory (`CanvasStructure`): its bytes,
 * premultiplied as the card holds them, and its size.
 */
export type HeldPixels = {
  pixels: Uint8ClampedArray
  width: number
  height: number
}

const MIB = 1024 * 1024

/**
 * What the copies moved off the card may hold in the page's memory, every picture together: a
 * quarter of what the device says it has, never more than a gibibyte — beside the page's own heap
 * and every other tab, the undo of its pictures is not worth more. `memory` is
 * `navigator.deviceMemory`, in GiB, which Chrome rounds to a power of two (32 on the bench's
 * machine): a gibibyte from 4 GiB up, 512 MiB at 2, 64 MiB on a 256 MiB phone. Safari and Firefox
 * do not say: half a gibibyte, six crops of a 2048² picture of five layers.
 */
export function spillBudgetFor(memory: number | undefined): number {
  if (memory === undefined) return 512 * MIB
  return Math.min(1024 * MIB, (memory * 1024 * MIB) / 4)
}

/** What the page's pool may hold, read from what the device says it has (`spillBudgetFor`). */
const pageBudget = (): number => spillBudgetFor(deviceMemory())

/** `navigator.deviceMemory`, where the browser gives it — a number of GiB, or nothing. */
function deviceMemory(): number | undefined {
  const told = globalThis.navigator
  if (!told || !('deviceMemory' in told)) return undefined
  return typeof told.deviceMemory === 'number' ? told.deviceMemory : undefined
}

/**
 * Whether a copy can leave the card for the page on `renderer`. WebGL only: its read hands back the
 * bytes as the card holds them, premultiplied, and `backOnCard` lays them back byte for byte. On
 * WebGPU Pixi reads a texture through a canvas of another format, which can come back blank — a
 * keep that cannot leave the card goes, and the history stops truthfully there.
 */
export const spillsOn = (renderer: Renderer): boolean => renderer.type === RendererType.WEBGL

/**
 * `texture` read into the page's memory as the card holds it. At the size the read hands back,
 * which is the bytes' own: straightened and multiplied again, a pixel fainter than its colour could
 * round to its neighbour, and a crop undone would not give back the picture it cut.
 */
export function heldInPage(renderer: Renderer, texture: RenderTexture): HeldPixels {
  const { pixels, width, height } = renderer.extract.pixels({ target: texture })
  return { pixels, width, height }
}

/**
 * `held` laid back on the card, in a surface of its own at its size, as it was read. The picture it
 * is uploaded through goes once poured.
 */
export function backOnCard(
  renderer: Renderer,
  { pixels, width, height }: HeldPixels,
): RenderTexture {
  const picture = textureOfPixels(pixels, { width, height }, 'rgba8unorm', 'premultiplied-alpha')
  const copy = copyOf(renderer, picture)
  picture.destroy(true)
  return copy
}

/** A keep in the page: what it weighs, and how its picture lets it go. */
type InPage = { bytes: number; lose: () => void }

/**
 * Every keep moved into the page, of every open picture, by the order its step was made in
 * (`stepOrder`) — one pool and one budget for the page: an engine per picture, each with a budget
 * of its own, let four pictures hold four times what the page can spare.
 */
const page = new Map<number, InPage>()
let made = 0

/** A keep's place in the order the steps of every picture were made in: the oldest go first. */
export function stepOrder(): number {
  made += 1
  return made
}

/** What wants a place in the page: a keep, by the order its step was made in, and its weight. */
type Weighed = { order: number; bytes: number }

/**
 * Makes room in the page for the keep `coming` off a picture's card, about to be read: of
 * everything held there and it, the newest stay while they fit, and from the first that does not,
 * every older one goes — strictly the oldest first, whatever their picture. A keep held goes
 * through its picture (`lose`), which lets the keeps older than it go with it. Whether it may enter
 * (`enterPage`): when it cannot — heavier than the whole budget, or older than what fills it —,
 * nothing held goes for it, and the history of its picture stops at it.
 */
export function roomInPage(coming: Weighed): boolean {
  const budget = pageBudget()
  const held = [...page].map(([order, { bytes }]) => ({ order, bytes }))
  const newestFirst = [...held, coming].sort((one, other) => other.order - one.order)
  const going: number[] = []
  let weight = 0
  let full = false
  for (const one of newestFirst) {
    full ||= weight + one.bytes > budget
    if (one === coming && full) return false
    if (full) going.push(one.order)
    else weight += one.bytes
  }
  // Gone already, some of them, when a newer one's picture let it go with it.
  for (const order of going) page.get(order)?.lose()
  return true
}

/** A keep enters the page, as `roomInPage` let it: counted until `leavePage`. */
export function enterPage(order: number, bytes: number, lose: () => void): void {
  page.set(order, { bytes, lose })
}

/** A keep leaves the page: poured back, let go with its step, or with its picture. */
export function leavePage(order: number): void {
  page.delete(order)
}
