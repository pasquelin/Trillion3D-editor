import type {
  ActorHandle,
  EffectHandle,
  Game,
  GameAudio,
  GameData,
  GameStreaming,
  GroundSurface,
  PlaySoundOptions,
  SoundHandle,
  PlayerHandle,
  Post,
  SavedData,
  SequenceHandle,
  SpawnEffectOptions,
  SpawnOptions,
  Ui,
} from '@game'
import type { World } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import { listeners as listenerSet } from '@/helpers/listeners'
import type { GameInput } from './input'
import { guarded, type ScriptLog } from './scripting'

/** The `game` every script hook receives, over one run of a level. */
type GameApiDeps = {
  engine: Engine
  world: World
  input: GameInput
  /** The HUD's texts and the interfaces, as one `game.ui`. */
  ui: Ui
  /** `game.data`: the game's tables and JSON files, read-only. */
  data: GameData
  player: PlayerHandle
  /** `game.post`: the level's post settings, live. */
  post: Post
  log: ScriptLog
  clock(): number
  find(name: string): ActorHandle | null
  findAll(tag: string): ActorHandle[]
  spawn(shape: Parameters<Game['spawn']>[0], options: SpawnOptions): ActorHandle
  restart(): void
  /** `game.loadScene`: asked of the game, which changes scene between two frames. */
  loadScene(scene: string, start?: string): void
  newGame(): void
  /** `game.saved`, the game's for every scene. */
  saved: SavedData
  /** `game.paused`, `game.pause()` and `game.resume()`: the game's pause (`RunningGame.paused`). */
  paused(): boolean
  pause(paused: boolean): void
  /** `game.sequence`: a sequence of the game by its file name or path, or a Sequence Player. */
  sequence(name: string): SequenceHandle | null
  /** `game.playSequence`: a new play of a sequence, its options read as they come from a script. */
  playSequence(name: string, options: unknown): SequenceHandle | null
  /** `game.effect` and `game.spawnEffect` (`particles/gameEffects.ts`). */
  effects: {
    effect(name: string): EffectHandle | null
    spawn(system: string, options?: SpawnEffectOptions): EffectHandle
  }
  /** `game.audio`, `game.sound` and `game.playSound` (`audio/gameSounds.ts`). */
  sounds: {
    audio: GameAudio
    sound(name: string): SoundHandle | null
    playSound(sound: string, options?: PlaySoundOptions): SoundHandle
  }
  /** `game.surfaceAt`: the terrains' ground at a point (`groundLayers.ts`). */
  surfaceAt(x: number, z: number): GroundSurface | null
  /** `game.streaming` (`gameStreaming.ts`). */
  streaming: GameStreaming
}

type GameApi = {
  game: Game
  /** Runs the `after` callbacks that came due by `time`. */
  tick(time: number): void
  /** Forgets every listener and timer: the level ends. */
  clear(): void
  /** Whether a script listens to an event of the bus, as `GameBus.listened` tells it. */
  listened: GameBus['listened']
}

type Timer = { at: number; callback: () => void }

/** A value as the Output Log shows it. */
function logText(value: unknown): string {
  if (typeof value === 'string') return value
  if (value instanceof Error) return value.message
  if (typeof value !== 'object' || value === null) return String(value)
  try {
    return JSON.stringify(value)
  } catch {
    return String(value)
  }
}

/** The one writer of a game's pace (a script's `game.timeDilation`, `play.timeDilation`). The
 *  engine refuses a value outside its bounds, naming them: the caller's guard says so. */
export function dilate(world: World, dilation: number): void {
  world.clock.timeDilation = dilation
}

/**
 * The game's bus: what a script or the game puts on it (`game.emit`) heard by each listener
 * (`game.on`), in its own guard; and whoever asks whether a script listens to an event — a
 * ragdoll's blows, which cost only while one does — told as its first listener comes and its last
 * goes.
 */
export function createBus(log: ScriptLog) {
  const listeners = new Map<string, Set<(data: unknown) => void>>()
  const askers = new Map<string, ReturnType<typeof listenerSet<boolean>>>()
  const tell = (event: string, listening: boolean) => askers.get(event)?.emit(listening)
  return {
    emit(event: string, data?: unknown) {
      for (const listener of [...(listeners.get(event) ?? [])])
        guarded(`game.on('${event}')`, () => listener(data), log)
    },
    on(event: string, listener: (data: unknown) => void): () => void {
      const set = listeners.get(event) ?? new Set()
      const first = set.size === 0
      set.add(listener)
      listeners.set(event, set)
      if (first) tell(event, true)
      return () => {
        // One of a bus cleared since tells nothing: the clear told it.
        if (!set.delete(listener) || set.size > 0 || listeners.get(event) !== set) return
        tell(event, false)
      }
    },
    /**
     * Tells `told` whether a script listens to `event`: at once while one does, then as its first
     * listener comes (true) and its last goes (false). Returns what stops it.
     */
    listened(event: string, told: (listening: boolean) => void): () => void {
      const asking = askers.get(event) ?? listenerSet<boolean>()
      askers.set(event, asking)
      const stop = asking.on(told)
      if (listeners.get(event)?.size) told(true)
      return stop
    },
    /** Every listener forgotten: whoever asks is told none listens any more. */
    clear() {
      const heard = [...listeners.keys()]
      listeners.clear()
      for (const event of heard) tell(event, false)
    },
  }
}

type GameBus = ReturnType<typeof createBus>

export function createGameApi(deps: GameApiDeps): GameApi {
  const bus = createBus(deps.log)
  let timers: Timer[] = []
  const state: Record<string, unknown> = {}

  const game: Game = {
    get time() {
      return deps.clock()
    },
    input: deps.input,
    ui: deps.ui,
    player: deps.player,
    post: deps.post,
    state,
    saved: deps.saved,
    data: deps.data,
    find: name => deps.find(String(name)),
    findAll: tag => deps.findAll(String(tag)),
    spawn: (shape, options = {}) => deps.spawn(shape, options),
    log: (...values) => deps.log('info', values.map(logText).join(' ')),
    emit: bus.emit,
    on: bus.on,
    restart: () => deps.restart(),
    loadScene: (scene, options) =>
      deps.loadScene(String(scene), typeof options?.start === 'string' ? options.start : undefined),
    newGame: () => deps.newGame(),
    get paused() {
      return deps.paused()
    },
    pause: () => deps.pause(true),
    resume: () => deps.pause(false),
    get timeDilation() {
      return deps.world.clock.timeDilation
    },
    set timeDilation(dilation) {
      dilate(deps.world, Number(dilation))
    },
    sequence: name => deps.sequence(String(name)),
    playSequence: (name, options) => deps.playSequence(String(name), options),
    effect: name => deps.effects.effect(String(name)),
    spawnEffect: (system, options) => deps.effects.spawn(String(system), options),
    audio: deps.sounds.audio,
    sound: name => deps.sounds.sound(String(name)),
    playSound: (sound, options) => deps.sounds.playSound(String(sound), options),
    surfaceAt: (x, z) => deps.surfaceAt(Number(x), Number(z)),
    streaming: deps.streaming,
    after(seconds, callback) {
      const delay = Number.isFinite(seconds) ? Math.max(0, seconds) : 0
      timers.push({ at: deps.clock() + delay, callback })
    },
    world: deps.world,
    engine: deps.engine,
  }

  return {
    game,
    tick(time) {
      if (!timers.some(timer => timer.at <= time)) return
      const due = timers.filter(timer => timer.at <= time)
      timers = timers.filter(timer => timer.at > time)
      for (const timer of due) guarded('game.after', timer.callback, deps.log)
    },
    clear() {
      bus.clear()
      timers = []
    },
    listened: bus.listened,
  }
}
