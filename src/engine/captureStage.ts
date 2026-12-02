import type { World } from 'trillion3d'
import { THUMBNAIL_SIZE } from '@shared/domain/project'
import { orElse } from '@shared/promises'
import { offScreenHost } from '@/engines/core/offScreenHost'
import { keyedQueue } from '@/helpers/keyedQueue'
import { disposeWorld } from '@/runtime/worldGone'
import { loadEngine, type Engine } from './loadEngine'
import { followProjectModules } from './openProjectModules'
import { THUMBNAIL_GROUND } from './thumbnailGround'
import { writeLog } from '@/stores/editor'
import { readyOrFault, sayWorldFaults } from './worldFaults'

/**
 * The one world the editor draws its unwatched pictures in — the Content Browser's thumbnails,
 * the foliage palette's (the same ones) and the material graph's node previews. Every world draws
 * on the engine's one device but allocates its own on it (sessions, shadows, targets), so they
 * share this one, out of sight: one shot at a time, each under its own look, and the world let
 * go once nothing has been asked for a while.
 */

export type CaptureStage = { engine: Engine; world: World }

/** What each holder of something kept for a world gives back when the world goes. */
const closers = new WeakMap<World, (() => void)[]>()

/** Has `giveBack` called once, when this world goes: for what a holder keeps on its account. */
export function onClosed({ world }: CaptureStage, giveBack: () => void): void {
  closers.set(world, [...(closers.get(world) ?? []), giveBack])
}

/**
 * What a shot is drawn under: a held exposure, its display curve (the film's when unsaid), and
 * whether the ground is left out — `clear`, drawn over black and read back through `clearedPixels`.
 */
export type CaptureLook = {
  exposure: number
  toneMapping?: World['toneMapping']
  clear?: boolean
}

/** What can drop a shot before its turn comes: a node preview edited again meanwhile. */
export type CaptureOptions = { signal?: AbortSignal }

/**
 * The sky's sun and light without its air: a metal needs something to reflect, and a horizon
 * behind a sphere reads as part of it.
 */
const CAPTURE_SKY = {
  atmosphere: false,
  sun: true,
  skyLight: true,
  heightFog: false,
  clouds: false,
}
/**
 * How long the world stays up after its last shot: a folder scrolled or a graph edited is a burst
 * of them, and a world opened again costs a device and a second or two before it draws.
 */
const IDLE_MS = 30_000

/** What a clear shot is drawn over: it adds nothing to the colour of what covers it in part. */
const BLACK = '#000000'

/** `clear` is the look the world was last dressed in: the engine's own setting is not read back. */
type Held = CaptureStage & { host: HTMLElement; film: World['toneMapping']; clear: boolean }

let held: Promise<Held> | null = null
let idle: ReturnType<typeof setTimeout> | null = null
const inTurn = keyedQueue()

async function opened(): Promise<Held> {
  const engine = await loadEngine()
  // A shot is drawn aside at its own size (`engine.capture`): the host only gives the world a
  // canvas with a size of its own, which a world needs to open.
  const host = offScreenHost(THUMBNAIL_SIZE, THUMBNAIL_SIZE)
  host.setAttribute('aria-hidden', 'true')
  const canvas = document.createElement('canvas')
  canvas.width = THUMBNAIL_SIZE
  canvas.height = THUMBNAIL_SIZE
  canvas.style.cssText = 'display:block;width:100%;height:100%'
  host.append(canvas)
  let world: World | null = null
  // The open project's modules followed, whichever project the shots are drawn for — but the sky,
  // the studio's own light (`CAPTURE_SKY`): a project without one gets no black thumbnails; and
  // the particles, a particle system file's picture being its particles, drawn whatever the
  // project says.
  let stopModules = (): void => {}
  let stopFaults = (): void => {}
  const stopHearing = (): void => {
    stopFaults()
    stopModules()
  }
  try {
    // No temporal smoothing: a shot is one image, with no history for its jitter to settle over.
    // No engine loading indicator: a shot is the editor's, never a page's (`EDITOR_WORLD`).
    world = engine.createWorld(canvas, {
      temporalAntialiasing: false,
      pixelRatio: 1,
      loadingIndicator: false,
    })
    // Its loading's faults in the Output Log: no engine indicator says them, and no one sees it.
    stopFaults = sayWorldFaults(world, 'The thumbnail stage', text =>
      writeLog('error', 'viewport', text),
    )
    stopModules = followProjectModules(world, { keeps: ['sky', 'particles'] })
    world.scene.sky = CAPTURE_SKY
    world.scene.background = engine.math.color(THUMBNAIL_GROUND)
    // A fault that stops its opening gives the world up — said in the Output Log above —: the
    // engine's `ready` would wait while it stands, and every shot queued behind it.
    if ((await readyOrFault(world).outcome) === 'fault')
      throw new Error('The thumbnail stage could not open')
    const stage: Held = { engine, world, host, film: world.toneMapping, clear: false }
    onClosed(stage, stopHearing)
    return stage
  } catch (error) {
    // Nothing of a world that did not open is left in the page: the next shot opens its own.
    stopHearing()
    if (world) disposeWorld(world)
    host.remove()
    throw error
  }
}

/**
 * The world being opened, forgotten if it fails: kept, a refused open failed every thumbnail and
 * node preview until the idle release, where the next shot may well find a device.
 */
function open(): Promise<Held> {
  const opening = opened()
  opening.catch(() => {
    if (held === opening) held = null
  })
  return opening
}

async function release(): Promise<void> {
  const gone = held
  held = null
  const stage = await orElse(gone ?? undefined, null)
  // Each on its own: one that fails must not keep the others, the world or its host alive.
  for (const giveBack of (stage && closers.get(stage.world)) ?? []) {
    try {
      giveBack()
    } catch (error) {
      console.warn('[trillion3d-editor] a hold on the capture world was not given back', error)
    }
  }
  if (stage) disposeWorld(stage.world)
  stage?.host.remove()
}

/**
 * Runs `take` on the one world dressed in `look`, after every shot asked before it — or rejects
 * with the signal's reason, untaken, when `signal` was aborted before its turn came.
 */
export function capture<T>(
  look: CaptureLook,
  take: (stage: CaptureStage) => Promise<T>,
  { signal }: CaptureOptions = {},
): Promise<T> {
  return inTurn('capture', async () => {
    signal?.throwIfAborted()
    if (idle) clearTimeout(idle)
    held ??= open()
    try {
      const stage = await held
      // Each written on a change only: a write marks the world's lights changed and asks a frame.
      if (stage.world.exposure !== look.exposure) stage.world.exposure = look.exposure
      const curve = look.toneMapping ?? stage.film
      if (stage.world.toneMapping !== curve) stage.world.toneMapping = curve
      const clear = look.clear ?? false
      // Written on a change only: the engine makes the image's targets again for an alpha channel.
      if (stage.clear !== clear) {
        stage.world.film = { propagateAlpha: clear }
        // The background lights and reflects nothing (measured: a metal's picture is the same).
        stage.world.scene.background = stage.engine.math.color(clear ? BLACK : THUMBNAIL_GROUND)
        stage.clear = clear
      }
      return await take(stage)
    } finally {
      idle = setTimeout(() => void release(), IDLE_MS)
    }
  })
}

/**
 * A clear shot's pixels (RGBA) as a picture's. The engine's alpha is the share of the ground left
 * VISIBLE (`propagateAlpha`), a picture's how much the subject covers; and the colour, drawn over
 * black, is what the subject adds: where it covers in part — glass —, divided by how much it
 * covers, and the panel shows through it instead.
 *
 * The shot is `samples` times the picture's `side`, each picture pixel the mean of its block: the
 * world draws no smoothing of its own, and a stepped outline shows on a transparent ground.
 */
export function clearedPixels(pixels: Uint8Array, side: number, samples = 1): Uint8ClampedArray {
  const width = side * samples
  const cleared = new Uint8ClampedArray(side * side * 4)
  for (let y = 0; y < side; y++)
    for (let x = 0; x < side; x++) {
      let [cover, red, green, blue] = [0, 0, 0, 0]
      for (let row = y * samples; row < (y + 1) * samples; row++)
        for (let column = x * samples; column < (x + 1) * samples; column++) {
          const at = (row * width + column) * 4
          const seen = (pixels[at + 3] ?? 255) / 255
          if (seen === 1) continue
          cover += 1 - seen
          red += pixels[at] ?? 0
          green += pixels[at + 1] ?? 0
          blue += pixels[at + 2] ?? 0
        }
      if (cover === 0) continue
      const at = (y * side + x) * 4
      cleared.set([red / cover, green / cover, blue / cover, (cover / samples ** 2) * 255], at)
    }
  return cleared
}
