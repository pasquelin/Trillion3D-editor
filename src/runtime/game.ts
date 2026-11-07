import type { GameData, Ui } from '@game'
import type { World } from 'trillion3d'
import { applyFields } from '@/engine/engineSettings'
import type { Level } from '@/model/level'
import { isLoadedModel, isMesh } from './actors'
import type { GameHandle, GameOptions } from './contract'
import { createGameData, loadGameData, NO_GAME_DATA } from './gameData'
import { gameSettings } from './gameSettings'
import { createHud } from './hud'
import { createInput } from './input'
import { loadInputMaps } from './inputMap'
import { messageOf } from '@shared/guards'
import { installGameModule } from './scripting'
import { holdPageAudio } from './audio/pageContext'
import { loadSequences, type SequenceModule } from './sequences'
import { startSession, type Session } from './session'
import { createGuiLayer } from './ui/guiLayer'

/**
 * A game: its own world on the canvas given, the level run in it (`session.ts`), the HUD over it
 * and the keyboard and mouse read for the scripts. The editor's play mode and every exported
 * game start one the same way (`contract.ts`).
 */
export type RunningGame = GameHandle & {
  readonly world: World
  /** Seconds the running level has played; 0 while it starts. */
  readonly time: number
  /** What its sounds play now (`sound.status`). */
  sounds(): ReturnType<Session['sounds']>
  /** The game's view as an image (the HUD is DOM, not in it). */
  screenshot(width: number, height: number, type?: 'image/png' | 'image/jpeg'): Promise<Blob>
  /**
   * The game's pause (`game.pause()`, `play.pause`, a hidden tab): the level's clock, its
   * scripts' updates and timers, the player, the physics, the animations, the sequences, the
   * particle effects and every sound stand still; the interfaces and their gestures go on.
   */
  paused: boolean
  /** Runs `frames` frames of a paused game, then holds it again: how many ran (none unpaused). */
  step(frames: number): Promise<number>
}

/** A frame longer than this (a tab in the background, a pause) counts as this. */
const MAX_STEP = 0.1

/** The most frames one `step` runs, as ADS caps its fixed steps. */
const MAX_STEPPED = 120

/**
 * A world opens no session on a scene holding no mesh and no model, and draws no frame without one:
 * a level with nothing to draw, or whose only model failed to load, would never run — its scripts,
 * its interfaces and its sky included. One mesh that shows nothing opens it, for the game's life.
 */
function openOnNothing(engine: GameOptions['engine'], world: World): void {
  let holds = false
  world.scene.traverse(node => {
    holds ||= isMesh(node) || isLoadedModel(node)
  })
  if (holds) return
  const opener = engine.object.mesh(engine.geometry.box(1, 1, 1), engine.material.meshBasic({}))
  opener.visible = false
  world.scene.add(opener)
  world.invalidate()
}

export function createGame(options: GameOptions): RunningGame {
  const { engine, canvas, log } = options
  installGameModule()
  const setup = gameSettings(options.project, options.level)
  const world = engine.createWorld(canvas, setup.world)
  for (const refused of applyFields(world.physics, setup.livePhysics))
    log('warning', `Engine physics setting refused: ${refused}`)
  const input = createInput(canvas.ownerDocument, canvas, text => log('warning', text))
  // Before the HUD, so a message stays over a menu.
  const gui = createGuiLayer({
    host: options.overlay,
    canvas,
    source: options.guis ?? null,
    url: path => options.assets.url(path),
    fonts: options.fonts ?? null,
    warn: text => log('warning', text),
  })
  const hud = createHud(options.overlay)
  const ui: Ui = { ...gui.api, text: hud.text, message: hud.message, clear: hud.clear }
  let session: Session | null = null
  let disposed = false
  let restartAsked = false
  let restarting: Promise<void> | null = null
  let sequences: readonly SequenceModule[] = []
  let data: GameData = NO_GAME_DATA
  let paused = false
  /** A `step` of a paused game: the frames left to run, and who waits for them. */
  let stepping: { left: number; ran: number; done: (ran: number) => void } | null = null

  const endStep = () => {
    stepping?.done(stepping.ran)
    stepping = null
  }

  /** What runs on the world's frames rather than on `session.step`: the physics, the particles. */
  const hold = (held: boolean) => {
    world.physics.paused = held
    session?.hold(held)
  }

  const setPaused = (next: boolean) => {
    if (disposed || next === paused) return
    paused = next
    endStep()
    hold(next)
    holdPageAudio(next)
    options.onPause?.(next)
  }

  const start = async (level: Level) => {
    const next = await startSession(
      {
        engine,
        world,
        assets: options.assets,
        scripts: options.scripts,
        input,
        ui,
        gui,
        log,
        sequences,
        data,
        audio: setup.audio,
        restart: () => void (restartAsked = true),
        paused: () => paused,
        pause: setPaused,
      },
      level,
    )
    if (disposed) return next.dispose()
    session = next
    // Not awaited: a model on its way opens the world on itself, whenever it lands.
    void next.idle().then(() => {
      if (!disposed) openOnNothing(engine, world)
    })
    // The game paused while the level was starting (a hidden tab).
    if (paused && !stepping) next.hold(true)
    world.invalidate()
  }

  const restart = () => {
    restarting ??= (async () => {
      // The level starts again running: a restart leaves no pause behind.
      setPaused(false)
      session?.dispose()
      session = null
      hud.clear()
      try {
        await start(options.reloadLevel ? await options.reloadLevel() : options.level)
      } catch (error) {
        log('error', `The level could not start again: ${messageOf(error)}`)
      } finally {
        restarting = null
      }
    })()
    return restarting
  }

  // The world rests when nothing changes; a game changes every frame, so each frame asks for the next.
  let firstFrame = () => {}
  const framing = new Promise<void>(resolve => (firstFrame = resolve))
  const stopFrames = world.beforeFrame(({ delta }) => {
    world.invalidate()
    firstFrame()
    const dt = Math.min(delta, MAX_STEP)
    // The last stepped frame's physics ran with it: held again from this one on.
    if (stepping?.left === 0) {
      hold(true)
      endStep()
    }
    input.sample()
    if (!paused || stepping)
      try {
        session?.step(dt)
      } catch (error) {
        log('error', `Game loop: ${messageOf(error)}`)
      }
    if (stepping) {
      stepping.left -= 1
      stepping.ran += 1
    }
    input.endFrame()
    gui.update()
    hud.update(dt)
    if (restartAsked && !disposed) {
      restartAsked = false
      void restart()
    }
  })

  const ready = (async () => {
    const warn = (text: string) => log('warning', text)
    // Independent chains of index and document fetches: one after another, an exported game paid
    // three round trips of each before its first frame.
    const [, maps, read, loaded] = await Promise.all([
      gui.load(),
      loadInputMaps(options.controls, warn),
      loadSequences(options.sequences, warn),
      loadGameData(options.dataTables, options.dataFiles, warn),
    ])
    input.useMaps(maps)
    sequences = read
    data = createGameData(loaded)
    await start(options.level)
    await world.ready
    // The first page visit measures the GPU before its first frame: ready is when the game runs.
    await framing
  })()

  return {
    world,
    ready,
    restart,
    get time() {
      return session?.time ?? 0
    },
    sounds: () => session?.sounds() ?? [],
    screenshot: (width, height, type = 'image/png') =>
      engine.capture.surface(world, { width, height, type }),
    get paused() {
      return paused
    },
    set paused(next) {
      setPaused(next)
    },
    step(frames) {
      if (!paused || disposed) return Promise.resolve(0)
      endStep()
      const left = Math.min(Math.max(Math.trunc(frames) || 1, 1), MAX_STEPPED)
      hold(false)
      return new Promise(done => (stepping = { left, ran: 0, done }))
    },
    dispose() {
      if (disposed) return
      setPaused(false)
      disposed = true
      stopFrames()
      session?.dispose()
      session = null
      input.dispose()
      gui.dispose()
      hud.dispose()
      if (canvas.ownerDocument.pointerLockElement === canvas) canvas.ownerDocument.exitPointerLock()
      world.dispose()
    },
  }
}
