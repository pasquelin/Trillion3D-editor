import type { GameData, Ui, WheelState } from '@game'
import type { Object3D, World } from 'trillion3d'
import {
  applyEngineSettings,
  mergedSettings,
  noteEngineSettings,
  writtenOn,
} from '@/engine/engineSettings'
import { applyProjectModules, moduleOn } from '@/engine/projectModules'
import { sameValues } from '@/helpers/objects'
import { animationBuilt, animationPlayed } from '@/model/animationModule'
import type { Actor, Level } from '@/model/level'
import { avatarSpawnOf, readAvatar, withAvatarAt } from '@/model/avatar'
import { documentStemOf } from '@/model/project'
import type { GameHandle, GameOptions } from './contract'
import { createGameData, loadGameData, NO_GAME_DATA } from './gameData'
import { createGameSave, savedSceneOf } from './gameSave'
import { gameSettings, playedLevel, type PlayedLevel } from './gameSettings'
import { createHud } from './hud'
import { createInput } from './input'
import { loadInputMaps, playedInputMaps, type ControlMaps } from './inputMap'
import { messageOf } from '@shared/guards'
import { keptOnce, orElse } from '@shared/promises'
import { installGameModule } from './scripting'
import { isUnder } from './actors'
import { filmCameraFor } from './lens'
import { holdPageAudio } from './audio/pageContext'
import { worldAudio } from './audio/worldAudio'
import { loadSequences, type SequenceCarry } from './sequences'
import { startSession, type Session } from './session'
import { createGuiLayer } from './ui/guiLayer'
import { keptView } from './worldView'
import { disposeWorld } from './worldGone'
import { sayWorldFaults } from '@/engine/worldFaults'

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
  /**
   * The scene's actors as the editor holds them while the game plays: the vehicles and the
   * ragdolls of the scene it was begun in tuned to them in place (`Session.tune`); another scene
   * the game went to plays from its file, and hears none.
   */
  tune(actors: readonly Actor[]): void
  /** Each wheel of the vehicle the player drives, after the last step (`Session.wheels`). */
  wheels(): WheelState[]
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

/** The listener's fields a scene may change and a change of scene gives back. */
const LISTENER_FIELDS: readonly (
  'volume' | 'paused' | 'timeScale' | 'maxVoices' | 'occlusionTraces' | 'hrtf'
)[] = ['volume', 'paused', 'timeScale', 'maxVoices', 'occlusionTraces', 'hrtf']

/** `target`'s `field` as it stands, and the closure that writes it back. */
function keep<T, K extends keyof T>(target: T, field: K): () => void {
  const value = target[field]
  return () => {
    target[field] = value
  }
}

/** A real frame longer than this (a tab in the background, a pause) counts as this, seconds. */
const MAX_STEP = 0.1

/** The most frames one `step` runs, as ADS caps its fixed steps. */
const MAX_STEPPED = 120

/** Seconds between two writes of `game.saved` while a scene plays. */
const FLUSH_EVERY = 1

/** A scene the game runs, or is about to: its file, and the Player Start it is entered by. */
type Scene = { level: Level; path: string | null; start?: string }

/**
 * A change asked of the game, and how the log names it; `travel`, for a change of scene, the scene
 * and the start it goes to as asked: asked again before it runs, it is the same one (`ask`).
 */
type Request = { what: string; run: () => Promise<void>; travel?: string }

/** A level begun at the Player Start labelled `start`, over the one it names. */
const enteredAt = (level: Level, start: string | undefined): Level =>
  start === undefined
    ? level
    : { ...level, settings: { ...level.settings, player: { ...level.settings.player, start } } }

export function createGame(options: GameOptions): RunningGame {
  const { engine, canvas, log } = options
  installGameModule()
  const setup = gameSettings(options.project, options.level)
  const world = engine.createWorld(canvas, {
    ...setup.world,
    ...(options.loadingIndicator === false && { loadingIndicator: false }),
  })
  // Its loading's faults in the game's log: under the editor's Play, no engine indicator says them.
  const stopFaults = sayWorldFaults(world, 'The game', text => log('error', text))
  // The project's modules switched off, as the editor's word, before any script runs: none of them
  // switches one on. Made without its physics where the project switched it off — the option
  // fetches its code —, the game still says it runs one, its word kept beneath the editor's: a play
  // that sees the module switched back on (Edit › Modules) simulates again, the level's gravity
  // written by each scene.
  applyProjectModules(world, options.project.modules)
  if (!moduleOn(options.project.modules, 'physics')) world.physics.enabled = true
  // Each scene's rig starts from the camera and controls the world was made with.
  const viewAsMade = keptView(world)
  // What the world was made with, so a scene changed to puts back what it leaves out (`settle`);
  // the live physics fields `createWorld` takes none of are written there.
  for (const refused of noteEngineSettings(world, setup.engine, setup.world.physics ?? {}))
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
  /**
   * The game's Level Sequences, read once, when a scene first plays its animation
   * (`animationPlayed`): a game the project switches it off for reads none, its files kept.
   */
  const readSequences = keptOnce(() => loadSequences(options.sequences, warn))
  /** The game mode's start sequence: played as a game begins anew, Play or `game.newGame()`. */
  const opening = options.project.game?.startSequence ?? null
  /** A visit of the exported game going on with the game it saved, in the scene it was in. */
  const continued = Boolean(options.resume && options.save && savedSceneOf(options.save))
  /**
   * What the game holds of its sequences across its scenes: its start sequence, played once as it
   * begins, whichever scene that is — none on a visit going on with its saved game —, then the
   * plays carrying over each change of scene.
   */
  const carry: SequenceCarry = { opening: continued ? null : opening, carried: [] }
  let data: GameData = NO_GAME_DATA
  let paused = false
  /** A `step` of a paused game: the frames left to run, and who waits for them. */
  let stepping: { left: number; ran: number; done: (ran: number) => void } | null = null

  const endStep = () => {
    stepping?.done(stepping.ran)
    stepping = null
  }

  /**
   * The world's clock (`world.clock.paused`), the engine's one switch for what runs on the world's
   * frames rather than on `session.step` — the physics, the particles born and in flight, the
   * clips, the avatar's controller, the material graphs' time, the sounds —, the world still drawn.
   * It stands while no scene plays — the first loading, then from a scene's end to the next one's
   * start, its scripts compiling and its files landing —, so the first frame shown is the scene's
   * first moment; and while the game is paused, but for the frames a `step` lets through.
   */
  const hold = () => {
    world.clock.paused = !session || (paused && !stepping)
  }
  // The first scene loads.
  hold()

  /** Warns of a write the engine refused: it must neither skip the others nor keep a scene from
   *  being entered. */
  const guarded = (what: string, write: () => void) => {
    try {
      write()
    } catch (refused) {
      warn(`${what} could not be written: ${messageOf(refused)}`)
    }
  }
  /**
   * The world's clock dilation and the listener's fields as they stand now, and the way back to
   * them: the engine's own fields, each kept by one typed pair (`keep`), each written on its own.
   */
  const readPace = () => {
    const { clock, listener } = world
    const restores = [
      keep(clock, 'timeDilation'),
      ...LISTENER_FIELDS.map(field => keep(listener, field)),
    ]
    return () => {
      for (const restore of restores) guarded('The pace', restore)
    }
  }
  /** The listener's node set, or none: one a scene set points into its session. */
  const setEarsNode = (node: Object3D | null) =>
    guarded('The listener’s node', () => (world.listener.node = node))
  /**
   * The pace as the game starts, before any script ran: what a change of scene gives back, so a
   * scene leaves no slow motion nor listener setting behind (the engine's own defaults, without
   * copying them here).
   */
  const restoreStartingPace = readPace()

  const setPaused = (next: boolean) => {
    if (disposed || next === paused) return
    paused = next
    endStep()
    hold()
    holdPageAudio(next)
    options.onPause?.(next)
  }

  /**
   * The scene with its avatar spawned at the Player Start it begins at (`avatar.ts`): on foot, the
   * avatar file its game mode names. One missing or unreadable leaves the start alone, said so.
   */
  const withAvatar = async (level: PlayedLevel): Promise<PlayedLevel> => {
    const spawn = avatarSpawnOf(level, level.settings.player)
    if (!spawn) return level
    const avatar = await readAvatar(at => options.assets.read(at), spawn.path)
    if (avatar) return withAvatarAt(level, avatar, spawn.startId)
    warn(
      `The avatar ${spawn.path} is not in the game, or is no avatar: the Player Start plays alone`,
    )
    return level
  }

  /** The project's word on the modules now: what each scene entered is built by. */
  const modulesNow = options.modules ?? (() => options.project.modules)
  /** The game's sound, none made while that word switches the audio off (`worldAudio`). */
  const sound = worldAudio(modulesNow)

  /** Runs `given`, the scene at `path` (`Scene`). */
  const start = async (given: Level, path: string | null) => {
    viewAsMade()
    // The project as it stands as the scene is entered: a module switched since Play is heard.
    const project = { ...options.project, modules: modulesNow() }
    // The scene as the project's modules build it (`playedLevel`, `sceneBuilt`), its avatar's
    // animation so too: the avatar, read from its file as the scene is entered, joins the scene once
    // built, and of the modules' decisions only the animation's reads an actor (`animationBuilt`,
    // the scene's own actors kept as they were built). With the animation off, no model plays, no
    // lens, no sequence — none asked of the engine, none read —, whatever a script asks of one
    // still (`stillSequences`), and the start sequence left in the carry for a scene that plays it.
    const level = animationBuilt(await withAvatar(playedLevel(project, given)), project.modules)
    const sequences = animationPlayed(project.modules) ? await readSequences() : null
    // Its lenses are drawn through the engine's film camera, fetched apart (`filmCameraFor`): a game
    // begun with the animation off has none until a scene entered with it on asks for it.
    await filmCameraFor(engine, project.modules)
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
        carry,
        scene: path,
        data,
        audio: setup.audio,
        sound,
        saved: save.data,
        restart: () => ask(restart()),
        loadScene: (scene, at) => ask(loadScene(scene, at)),
        // Nothing once a change of scene is under way: the scene asking is being left, and the
        // player would see the scene that change enters, then this one at once. A script's call
        // keeps the rule of every ask: the latest wins.
        openScene: (scene, at) => {
          if (!changing) ask(loadScene(scene, at))
        },
        newGame: () => ask(newGame()),
        paused: () => paused,
        wanted: () => !disposed,
        pause: setPaused,
        showHud: shown => hud.show(shown),
      },
      level,
    )
    if (!next) return
    if (disposed) return next.dispose()
    // Its game has begun — its sequences, its scripts' onStart —: the world's time runs from the
    // next frame on, unless the game is paused.
    session = next
    hold()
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
   * again for the few it cannot — a physics budget among them, the world carried over. Not
   * written — the schema could not be read —, the world still holds what it held, and the next
   * scene is weighed against that.
   */
  const settle = async (to: Level) => {
    const after = mergedSettings(options.project, to)
    if (sameValues(writtenOn(world) ?? {}, after)) return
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
    await start(enteredAt(next.level, next.start), next.path)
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
    reading: () => Promise<Scene | null>,
    failure: string,
    leaving: () => () => void = () => () => {},
  ): Request => ({
    what,
    run: async () => {
      let next: Scene | null
      try {
        next = await reading()
      } catch (error) {
        return log('error', `${failure}: ${messageOf(error)}`)
      }
      // None: the scene asked is the one the game is already entering.
      if (!next || disposed) return
      const left = current
      // The scene starts running: a change leaves no pause, slow motion nor listener setting.
      setPaused(false)
      const kept = readPace()
      const keptNode = world.listener.node
      // Disposed first: a script's onDestroy may write the pace, which must not reach the next.
      session?.dispose()
      session = null
      hold()
      // A scene starts with no listener node: the one a scene set points into its session.
      restoreStartingPace()
      setEarsNode(null)
      hud.clear()
      const undo = leaving()
      try {
        await enter(next)
      } catch (error) {
        log('error', `${failure}: ${messageOf(error)}`)
        undo()
        if (disposed) return
        // The scene entered again is the one left: it keeps the pace it had.
        kept()
        // Its node only if it still stands in the scene: else it belonged to the disposed session.
        setEarsNode(keptNode && isUnder(keptNode, world.scene) ? keptNode : null)
        try {
          await enter(left)
        } catch (again) {
          log('error', `${left.level.name} could not start again either: ${messageOf(again)}`)
        }
      }
    },
  })

  /**
   * Asks for `request`: the latest asked wins, and the one it replaces is said. A change of scene
   * asked again before it runs — a button clicked twice in a frame — is that one travel.
   */
  const ask = (request: Request) => {
    if (request.travel !== undefined && pending?.travel === request.travel) return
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

  const loadScene = (target: string, at?: string): Request => {
    // Asked while a change runs — a script asking again at each frame as its scene is read, the
    // scene left still playing —, the scene that change has just entered, by its name or its
    // path, is that one travel: entered twice, its start would play again.
    const behind = changing !== null
    return {
      ...change(
        `game.loadScene('${target}')`,
        async () => {
          const path = await sceneNamed(target)
          if (behind && path === current.path && (at || undefined) === current.start) return null
          return { level: await readScene(path), path, ...(at && { start: at }) }
        },
        `The scene ${target} could not be loaded`,
      ),
      // An empty start is none, as the change reads it.
      travel: JSON.stringify([target, at || null]),
    }
  }

  /**
   * The saved values forgotten as the start scene begins — its scripts find none —, nothing played
   * on into it and its start sequence played, as Play begins a game; all given back when it cannot
   * be read or cannot start: a new game that fails loses nothing.
   */
  const newGame = () => {
    const path = options.project.startLevel
    return change(
      'game.newGame()',
      async () => ({ level: await readScene(path), path }),
      'The game could not start again',
      () => {
        const giveBack = save.forget()
        const { opening: held, carried } = carry
        carry.opening = opening
        carry.carried = []
        return () => {
          giveBack()
          carry.opening = held
          carry.carried = carried
        }
      },
    )
  }

  let sinceFlush = 0
  // The world rests when nothing changes; a game changes every frame, so each frame asks for the next.
  let firstFrame = () => {}
  const framing = new Promise<void>(resolve => (firstFrame = resolve))
  // `delta` is the world's seconds, none while its clock stands; the page's own run on `realDelta`.
  const stopFrames = world.beforeFrame(({ delta, realDelta }) => {
    world.invalidate()
    firstFrame()
    // The engine's own dilated delta, capped as a real frame of MAX_STEP would be (a tab in the
    // background): scripts, effects and physics stay on one clock.
    const dt = Math.min(delta, MAX_STEP * world.clock.timeDilation)
    // The last stepped frame ran with the world's clock going: held again from this one on.
    if (stepping?.left === 0) {
      endStep()
      hold()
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
    // A message counts down in page time: one shown as the game pauses goes on its own.
    hud.update(Math.min(realDelta, MAX_STEP))
    // What the scripts saved, written at most once a second: a script saving its place every
    // frame would block the page. A change of scene, a Stop and a page left write it at once.
    sinceFlush += realDelta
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
    const [, controls, loaded] = await Promise.all([
      gui.load(),
      loadInputMaps(options.controls, warn),
      loadGameData(options.dataTables, options.dataFiles, warn),
      // Beside them, for a first scene that plays its animation (`readSequences`).
      animationPlayed(modulesNow()) && readSequences(),
    ])
    maps = controls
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
    tune(actors) {
      if (current.path === (options.levelPath ?? null)) session?.tune(actors)
    },
    wheels: () => session?.wheels() ?? [],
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
      const ran = new Promise<number>(done => (stepping = { left, ran: 0, done }))
      hold()
      return ran
    },
    dispose() {
      if (disposed) return
      setPaused(false)
      disposed = true
      stopFrames()
      stopFaults()
      session?.dispose()
      session = null
      save.flush()
      view?.removeEventListener('pagehide', save.flush)
      input.dispose()
      gui.dispose()
      hud.dispose()
      if (canvas.ownerDocument.pointerLockElement === canvas) canvas.ownerDocument.exitPointerLock()
      disposeWorld(world)
    },
  }
}
