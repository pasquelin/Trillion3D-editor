import type { GameData, Ui } from '@game'
import type { World } from 'trillion3d'
import {
  applyEngineSettings,
  mergedSettings,
  noteEngineSettings,
  writtenOn,
} from '@/engine/engineSettings'
import { sameValues } from '@/helpers/objects'
import type { Level } from '@/model/level'
import { documentStemOf } from '@/model/project'
import { isLoadedModel, isMesh } from './actors'
import type { GameHandle, GameOptions } from './contract'
import { createGameData, loadGameData, NO_GAME_DATA } from './gameData'
import { createGameSave } from './gameSave'
import { creationPhysicsChanged, gameSettings, playedLevel } from './gameSettings'
import { createHud } from './hud'
import { createInput } from './input'
import { loadInputMaps, playedInputMaps, type ControlMaps } from './inputMap'
import { messageOf } from '@shared/guards'
import { orElse } from '@shared/promises'
import { installGameModule } from './scripting'
import { holdPageAudio } from './audio/pageContext'
import { loadSequences, type SequenceModule } from './sequences'
import { startSession, type Session } from './session'
import { createGuiLayer } from './ui/guiLayer'
import { keptView } from './worldView'

/**
 * A game: its own world on the canvas given, the level run in it (`session.ts`), the HUD over it
 * and the keyboard and mouse read for the scripts. The editor's play mode and every exported
 * game start one the same way (`contract.ts`).
 */
export type RunningGame = GameHandle & {
  readonly world: World
  /** Forgets what `game.saved` holds, when the game plays `projectId` (`play.clearSave`). */
  forgetSave(projectId: string): void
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

/** Seconds between two writes of `game.saved` while a scene plays. */
const FLUSH_EVERY = 1

/** A scene the game runs, or is about to: its file, and the Player Start it is entered by. */
type Scene = { level: Level; path: string | null; start?: string }

/** A change asked of the game, and how the log names it. */
type Request = { what: string; run: () => Promise<void> }

/** A level begun at the Player Start labelled `start`, over the one it names. */
const enteredAt = (level: Level, start: string | undefined): Level =>
  start === undefined
    ? level
    : { ...level, settings: { ...level.settings, player: { ...level.settings.player, start } } }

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
  // Each scene's rig starts from the camera and controls the world was made with.
  const viewAsMade = keptView(world)
  // What the world was made with, so a scene changed to puts back what it leaves out (`settle`);
  // the live physics fields `createWorld` takes none of are written there.
  for (const refused of noteEngineSettings(world, setup.engine))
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
  /**
   * What was asked last — the scene again, another, a new game —, run at the frame's end or once
   * the change under way has ended; one asked after it replaces it.
   */
  let pending: Request | null = null
  /** The change under way. */
  let changing: Promise<void> | null = null
  const warn = (text: string) => log('warning', text)
  const save = createGameSave(options.save ?? null, warn)
  // A page closed or left mid-frame keeps what its scripts saved that frame.
  const view = canvas.ownerDocument.defaultView
  view?.addEventListener('pagehide', save.flush)
  let current: Scene = {
    level: options.level,
    path: options.levelPath ?? null,
    ...(options.start && { start: options.start }),
  }
  let maps: ControlMaps = { listed: [], maps: [] }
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

  const start = async (given: Level) => {
    viewAsMade()
    const level = playedLevel(options.project, given)
    const { controls, player } = level.settings
    // Its maps, its player's over the context it plays (`playedInputMaps`), before its scripts.
    const played = playedInputMaps(maps, { controls, mode: player.mode }, path =>
      warn(`The player's control map ${path} is not in the game: the built-in keys play`),
    )
    input.useMaps(played.map(one => one.map))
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
        saved: save.data,
        restart: () => ask(restart()),
        loadScene: (scene, at) => ask(loadScene(scene, at)),
        newGame: () => ask(newGame()),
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

  /** A scene of the game by project path or name; a name two scenes share is refused. */
  const sceneNamed = async (target: string): Promise<string> => {
    const paths = await options.scenes.list()
    if (paths.includes(target)) return target
    const named = paths.filter(path => documentStemOf(path) === target)
    const [path] = named
    if (named.length === 1 && path) return path
    throw new Error(
      named.length
        ? `${target} names ${named.length} scenes (${named.join(', ')}): give its path`
        : `the game has no scene ${target}`,
    )
  }

  /** A scene from its file; a level given without one is played again as it was given. */
  const readScene = async (path: string | null): Promise<Level> =>
    path === null ? options.level : options.scenes.read(path)

  /**
   * The engine settings of the scene changed to, written on the running world where they differ
   * from what it holds (`writtenOn`, the one record of it) — what they leave out back to the
   * engine's own (`applyEngineSettings`): the engine takes them in place, and opens its session
   * again for the few it cannot. The physics read at creation stay the first scene's. Not
   * written — the schema could not be read —, the world still holds what it held, and the next
   * scene is weighed against that.
   */
  const settle = async (to: Level) => {
    const after = mergedSettings(options.project, to)
    if (sameValues(writtenOn(world) ?? {}, after)) return
    const fixed = creationPhysicsChanged(setup.engine.physics, after.physics)
    if (fixed.length)
      warn(
        `${to.name}: the physics' ${fixed.join(', ')} are read when the world is made: the game keeps those of ${options.level.name}`,
      )
    const schema = await orElse(options.engineSchema(), null)
    // Stopped meanwhile: the world is gone.
    if (disposed) return
    if (!schema) {
      warn(
        `${to.name}: its engine settings differ from those the world holds, and the engine's schema could not be read: the game keeps those it has`,
      )
      return
    }
    for (const refused of applyEngineSettings(world, schema, after, { physics: true }))
      warn(`Engine setting refused: ${refused}`)
  }

  /**
   * Runs `next`: the world given its engine settings, its session built; then — only once it
   * plays — it is the scene the game is in, kept for the next visit.
   */
  const enter = async (next: Scene) => {
    await settle(next.level)
    // Stopped meanwhile: nothing is saved, nothing is built.
    if (disposed) return
    await start(enteredAt(next.level, next.start))
    if (disposed) return
    current = next
    if (options.resume && next.path)
      save.setScene({ path: next.path, ...(next.start && { start: next.start }) })
    save.flush()
  }

  /**
   * A change of scene: it leaves the running scene for the one `reading` finds — read before
   * anything stops, so a scene that cannot be found or read leaves the game as it was. One that
   * cannot start puts the scene that played back, and what `leaving` did is undone.
   */
  const change = (
    what: string,
    reading: () => Promise<Scene>,
    failure: string,
    leaving: () => () => void = () => () => {},
  ): Request => ({
    what,
    run: async () => {
      let next: Scene
      try {
        next = await reading()
      } catch (error) {
        return log('error', `${failure}: ${messageOf(error)}`)
      }
      if (disposed) return
      const left = current
      // The scene starts running: a change leaves no pause behind.
      setPaused(false)
      session?.dispose()
      session = null
      hud.clear()
      const undo = leaving()
      try {
        await enter(next)
      } catch (error) {
        log('error', `${failure}: ${messageOf(error)}`)
        undo()
        if (disposed) return
        try {
          await enter(left)
        } catch (again) {
          log('error', `${left.level.name} could not start again either: ${messageOf(again)}`)
        }
      }
    },
  })

  /** Asks for `request`: the latest asked wins, and the one it replaces is said. */
  const ask = (request: Request) => {
    if (pending) warn(`${pending.what} is dropped: ${request.what} was asked after it`)
    pending = request
  }

  /**
   * Runs what is pending, once no change is under way. Settles once the change it ran — or, one
   * being under way, the one after it — has ended.
   */
  const runPending = (): Promise<void> => {
    // Once this change ends, the one after it has begun: what the caller waits for.
    if (changing) return changing.then(() => changing ?? undefined)
    if (!pending || disposed) return Promise.resolve()
    const request = pending
    pending = null
    return underway(request.run())
  }

  /** `running` as the change under way: what is asked meanwhile runs once it has ended. */
  const underway = (running: Promise<void>): Promise<void> => {
    const ended = running
      .catch(() => {
        // Said by who started it: the request's own log, or `ready` for the first scene.
      })
      .finally(() => {
        changing = null
        void runPending()
      })
    changing = ended
    return ended
  }

  const restart = () =>
    change(
      'game.restart()',
      async () => ({ ...current, level: await readScene(current.path) }),
      'The level could not start again',
    )

  const loadScene = (target: string, at?: string) =>
    change(
      `game.loadScene('${target}')`,
      async () => {
        const path = await sceneNamed(target)
        return { level: await readScene(path), path, ...(at && { start: at }) }
      },
      `The scene ${target} could not be loaded`,
    )

  /**
   * The saved values forgotten as the start scene begins — its scripts find none — and given back
   * when it cannot be read or cannot start: a new game that fails loses nothing.
   */
  const newGame = () => {
    const path = options.project.startLevel
    return change(
      'game.newGame()',
      async () => ({ level: await readScene(path), path }),
      'The game could not start again',
      save.forget,
    )
  }

  let sinceFlush = 0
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
    // What the scripts saved, written at most once a second: a script saving its place every
    // frame would block the page. A change of scene, a Stop and a page left write it at once.
    sinceFlush += delta
    if (sinceFlush >= FLUSH_EVERY) {
      sinceFlush = 0
      save.flush()
    }
    if (pending && !changing && !disposed) void runPending()
  })

  // The first scene, read and started: the first change, which one asked meanwhile (a restart
  // right after Play) waits for, so two never build at once.
  const first = (async () => {
    // Independent chains of index and document fetches: one after another, an exported game paid
    // three round trips of each before its first frame.
    const [, controls, read, loaded] = await Promise.all([
      gui.load(),
      loadInputMaps(options.controls, warn),
      loadSequences(options.sequences, warn),
      loadGameData(options.dataTables, options.dataFiles, warn),
    ])
    maps = controls
    sequences = read
    data = createGameData(loaded)
    try {
      await enter(current)
    } catch (error) {
      // A visit resumed on a scene that no longer starts (a model or a script broken by a new
      // export) begins on the start scene, rather than on a failure at every visit.
      const home = options.project.startLevel
      if (!options.resume || current.path === home) throw error
      log(
        'error',
        `${current.level.name} could not start (${messageOf(error)}): the game begins on its start scene`,
      )
      await enter({ level: await options.scenes.read(home), path: home })
    }
  })()
  void underway(first)

  const ready = (async () => {
    await first
    await world.ready
    // The first page visit measures the GPU before its first frame: ready is when the game runs.
    await framing
  })()

  return {
    world,
    ready,
    restart: () => {
      ask(restart())
      return runPending()
    },
    forgetSave(projectId) {
      if (projectId !== options.project.id) return
      save.data.clear()
      save.flush()
    },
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
      save.flush()
      view?.removeEventListener('pagehide', save.flush)
      input.dispose()
      gui.dispose()
      hud.dispose()
      if (canvas.ownerDocument.pointerLockElement === canvas) canvas.ownerDocument.exitPointerLock()
      world.dispose()
    },
  }
}
