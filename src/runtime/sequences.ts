import { z } from 'zod'
import type { Camera, SequenceView } from 'trillion3d'
import type { SequenceHandle } from '@game'
import { SequencePlaySettings, type ActorOf, type SceneTravel } from '@/model/level'
import { documentStemOf } from '@/model/project'
import type { EventThen, Sequence, SequenceBinding } from '@/model/sequence'
import { sequenceOf } from '@/model/sequenceFile'
import { playedSequenceOf, sequenceFinder } from '@/model/sequencePlayer'
import { cachedOn } from '@/engines/core/cachedOn'
import { messageOf } from '@shared/guards'
import type { Us } from '@shared/domain/time'
import type { DocumentSource } from './build'
import { composeSequence, type ComposedSequence, type SequenceLookup } from './sequenceCompose'
import { carriedTrack, type PawnFrame } from './sequencePawnFrame'
import {
  createSequencePlayer,
  type SequencePlayer,
  type SequencePlayerHost,
} from './sequencePlayer'
import type { SequencePlayback } from './sequenceSpec'

/** A sequence with the file it was read from. */
export type SequenceModule = { path: string; sequence: Sequence }

/**
 * Every sequence of the game — the project's in play mode, `game/`'s in an exported game; one
 * that cannot be read is said and left out.
 */
export async function loadSequences(
  source: DocumentSource | undefined,
  warn: (text: string) => void,
): Promise<SequenceModule[]> {
  if (!source) return []
  const paths = await source.list().catch(error => {
    warn(`Sequences could not be listed: ${messageOf(error)}`)
    return []
  })
  const read = await Promise.all(
    paths.map(async (path): Promise<SequenceModule[]> => {
      try {
        return [{ path, sequence: sequenceOf(await source.read(path)) }]
      } catch (error) {
        warn(`${path} is not a sequence the game can play: ${messageOf(error)}`)
        return []
      }
    }),
  )
  return read.flat()
}

export type GameSequences = {
  /**
   * `game.sequence`: the first sequence player of the scene whose sequence has that file name or
   * project path, else that sequence played on its own, else the sequence player of that name.
   */
  find(name: string): SequenceHandle | null
  /**
   * `game.playSequence`: a new play of the sequence `find` names, as `find` names it — by path or
   * file name the first sequence player of the scene playing it, else that sequence alone, then a
   * sequence player by its own name —, that player's binding overrides kept, with the settings a
   * script gives (`options`, a sequence player's, checked), begun at once; the play the last call
   * began for that sequence is stopped and let go first. Null, said, when no sequence answers or
   * an option is not one, `who` naming the caller in the log: a script's call by default.
   */
  launch(name: string, options: unknown, who?: string): SequenceHandle | null
  /**
   * The game begins, its scripts' `onStart` next: the sequence players that start with the scene
   * play from here, and those waiting on an event hear the bus. Never before: the world's frames
   * run while the scene loads (its scripts compile), and would play a start sequence — and pass
   * its events — before the player sees the game. Once a run; nothing once it is let go.
   */
  start(): void
  /** The trigger actors whose entry starts a sequence player of the scene. */
  readonly triggers: ReadonlySet<string>
  /** The player entered the trigger actor `id`: the sequence players waiting on it play. */
  entered(id: string): void
  /**
   * After the scripts and the rig: what the sequences write stands, as the game's last word; a
   * sequence player's skip key pressed this frame ends its play — one begun before this frame:
   * the press that began it, a script hearing the same key, skips nothing.
   */
  step(): void
  dispose(): void
}

/** What a sequence player does to the game while it plays, and what it reads of the game. */
export type SequenceStage = {
  /** The player's controls at rest (true), or given back. */
  lockControls(locked: boolean): void
  hidePawn(hidden: boolean): void
  /** The HUD's texts and messages hidden (true), or shown again; the interfaces stay. */
  hideHud(hidden: boolean): void
  /**
   * A play moves the pawn (true) — a Player binding's transform —: the body follows where it
   * puts the pawn, paused or playing, until the last that did has ended (false), then goes on
   * from there.
   */
  drivePawn(driven: boolean): void
  /** Whether a key went down this frame (`game.input.pressed`). */
  pressed(key: string): boolean
  /** Hears an event of the game's bus; answers what stops hearing it. */
  on(event: string, listener: () => void): () => void
  /** Takes the player to another scene, as a trigger's change of scene does. */
  loadScene(travel: SceneTravel): void
}

/** The actor the player plays, which a Player binding drives. */
export type ScenePawn = {
  /** Its actor id: the Player Start walked under, the vehicle driven. */
  id: string
  /**
   * Where a Player binding keyed on the actor `standInId` was keyed (`pawnFrameOf`); null where
   * its keys are the pawn's as they are.
   */
  frameOf(standInId: string): PawnFrame | null
}

/** The scene's sequence players, and the actor its player plays, which a Player binding drives. */
export type SceneSequences = {
  players: readonly ActorOf<'sequencePlayer'>[]
  /** Null without a pawn. */
  pawn: ScenePawn | null
}

/** Who plays a sequence's parts in a scene: the actors standing in for its bindings, the pawn. */
type Cast = { overrides: Readonly<Record<string, string>>; pawn: ScenePawn | null }

/**
 * Each Player binding's tracks as the pawn plays them (`castSequence`), by binding, then by how far
 * on its clock they are carried.
 */
type PawnTracks = WeakMap<SequenceBinding, Map<Us, SequenceBinding['tracks']>>

/**
 * `sequence` with each binding on the actor that plays it in this scene: the player's pawn for a
 * Player binding — its transform keys carried from its stand-in's frame into the pawn's, up to
 * `until` on its clock (its end; further where a section of another plays it past it); none
 * without a pawn, its tracks then playing nothing —, the actor a sequence player puts in its
 * place, else its own. A binding played by another actor spawns nothing, and the camera cuts
 * follow the camera they named. `carried` keeps the Player bindings' tracks once worked out as far
 * as `until`: the pawn of a run is one, every play reading a sequence as far shares them. `false`:
 * the keys are left as keyed — who plays what, what it moves, spawns and writes, without the work
 * of carrying them.
 */
export function castSequence(
  sequence: Sequence,
  { overrides, pawn }: Cast,
  carried: PawnTracks | false = new WeakMap(),
  until: Us = sequence.end,
): Sequence {
  const moved = new Map<string, string>()
  let recast = false
  const range = { start: sequence.start, end: until, fps: sequence.fps }
  /** A Player binding's tracks as the pawn plays them: carried from its stand-in's frame. */
  const pawnTracks = (binding: SequenceBinding): SequenceBinding['tracks'] => {
    if (!carried) return binding.tracks
    const byReach = cachedOn(carried, binding, () => new Map<Us, SequenceBinding['tracks']>())
    const kept = byReach.get(until)
    if (kept) return kept
    const frame = pawn?.frameOf(binding.actorId) ?? null
    const tracks = frame
      ? binding.tracks.map(track =>
          track.property === 'transform' ? carriedTrack(track, frame, range) : track,
        )
      : binding.tracks
    byReach.set(until, tracks)
    return tracks
  }
  const bindings = sequence.bindings.flatMap(binding => {
    const to = binding.player ? (pawn?.id ?? null) : overrides[binding.id] || binding.actorId
    if (!binding.player && to === binding.actorId) return [binding]
    recast = true
    if (to === null) return []
    moved.set(binding.actorId, to)
    const { spawn: _spawn, ...possessed } = binding
    if (!binding.player) return [{ ...possessed, actorId: to }]
    return [{ ...possessed, actorId: to, tracks: pawnTracks(binding) }]
  })
  if (!recast) return sequence
  const cuts = sequence.cuts.map(cut => {
    const to = moved.get(cut.cameraId)
    return to ? { ...cut, cameraId: to } : cut
  })
  return { ...sequence, bindings, cuts }
}

/**
 * How far a play reads each sequence it nests, by path, from what it composes (`composeSequence`):
 * its end, or further where a section plays it longer than it lasts — what its Player bindings are
 * carried up to. Only that play's sections count: a long one of a sequence not played bakes nothing.
 */
function reachOf(composed: ComposedSequence, reach = new Map<string, Us>()): Map<string, Us> {
  for (const { sub, composed: inner } of composed.layers) {
    const { start, end } = inner.sequence
    reach.set(sub.path, Math.max(reach.get(sub.path) ?? end, start + sub.offset + sub.duration))
    reachOf(inner, reach)
  }
  return reach
}

/** How a sequence player plays its sequence: each setting it leaves out at its default. */
const playbackOf = (settings: SequencePlaySettings): SequencePlayback => ({
  loop: settings.loop ?? false,
  playRate: settings.playRate ?? 1,
  pauseAtEnd: settings.pauseAtEnd ?? false,
})

/** What a play does once it has ended, said as an event's `then` says it; null for nothing. */
const endOf = (settings: SequencePlaySettings): EventThen | null =>
  settings.atEnd === 'openScene'
    ? { kind: 'openScene', travel: settings.endScene }
    : settings.atEnd === 'playSequence'
      ? { kind: 'playSequence', sequence: settings.endSequence }
      : null

/** A play's view of the game's (`sharedView`), and its place among those asking for a cut. */
type LentView = SequenceView & {
  /** Its play begins: it comes after every play begun before. */
  begin(): void
  /** Its play has ended or stopped: a seek that asks for a cut again takes a place anew. */
  end(): void
}

/**
 * The view the game's sequences share, as the reference editor's: each play lends its cuts through
 * a view of its own (`lend`), and of the plays asking for a cut the one begun last has the view —
 * an earlier one's cut back on air once it gives back, the game's own camera once none asks,
 * unless another was put on air meanwhile. A play keeps its place for its whole play: its later
 * shots, its sequence made again, a hold at its end never put it before one begun after it. The
 * engine's camera cut track puts its shot on its view at every frame: two plays on the one view
 * put their cameras on air in turn, twice a frame, the character re-pointed at each
 * (`controls.follow`).
 */
function sharedView(view: SequenceView) {
  /** Each play's place — the later its play began, the higher —, and whether that play runs. */
  type Lender = { turn: number; playing: boolean }
  let turns = 0
  /** The camera each play asking for a cut asks. */
  const asking = new Map<Lender, Camera>()
  /** The camera on air before the first ask; null while none asks. */
  let own: Camera | null = null
  /** The camera last put on air. */
  let shown: Camera | null = null
  const show = () => {
    let latest: Lender | null = null
    for (const lender of asking.keys()) if (!latest || lender.turn > latest.turn) latest = lender
    const camera = latest && asking.get(latest)
    if (camera) {
      if (view.camera !== camera) view.camera = camera
      shown = camera
      return
    }
    if (own && view.camera === shown && view.camera !== own) view.camera = own
    own = shown = null
  }
  return {
    lend(): LentView {
      const lender: Lender = { turn: 0, playing: false }
      return {
        // A play asking nothing reads the camera it would give back: the game's own.
        get camera() {
          return asking.get(lender) ?? own ?? view.camera
        },
        set camera(next: Camera) {
          const asks = asking.has(lender)
          if (!asks && next === (own ?? view.camera)) return
          // Given back what it read before asking: the play asks nothing more.
          if (asks && next === own) asking.delete(lender)
          else {
            own ??= view.camera
            // A sequence sought while it does not play — never played, stopped or ended — takes
            // its place as it starts asking, as a play begun then would.
            if (!asks && !lender.playing) lender.turn = ++turns
            asking.set(lender, next)
          }
          show()
        },
        begin() {
          lender.turn = ++turns
          lender.playing = true
          // Played again holding a cut — paused at its end — under a later play's: its held shot
          // is not put on air for the frame before its first; that one asks in its new place.
          const held = asking.get(lender)
          if (held && held !== view.camera) {
            asking.delete(lender)
            show()
          }
        },
        end() {
          lender.playing = false
        },
      }
    },
    /**
     * The plays let go together — the game stopped, a scene opened —: the game's camera back at
     * once, rather than each earlier play's cut on air in turn as the later ones give back.
     */
    release() {
      asking.clear()
      show()
    },
  }
}

/** Something sequence players hold while they play, given back once the last that held it ends. */
function counted(apply: (held: boolean) => void) {
  let holders = 0
  return {
    take() {
      holders += 1
      if (holders === 1) apply(true)
    },
    give() {
      if (holders === 0) return
      holders -= 1
      if (holders === 0) apply(false)
    },
    release() {
      if (holders === 0) return
      holders = 0
      apply(false)
    },
  }
}

/** A sequence of the game, and who plays its parts in the scene. */
type Casting = { path: string; sequence: Sequence; cast: Cast }

/** A sequence player of the scene, on its own engine player. */
type Staged = Casting & { actor: ActorOf<'sequencePlayer'>; player: SequencePlayer }

/**
 * The sequences of one run of a scene, each on the engine's own sequence player: every sequence of
 * the game on its own, for a script, each sequence player of the scene, an independent play
 * with its own settings and binding overrides, and each play a script begins with its own
 * (`launch`). Nothing plays before the game begins (`start`): one that starts with the scene plays
 * from the game's first frame; one waiting on a trigger or an event plays each time it comes.
 * While one plays, it holds what it asks of the game — the controls, the pawn, the HUD —, and gives
 * them back as it ends. An event passed does what its `then` says, as an end does.
 */
export function createGameSequences(
  modules: readonly SequenceModule[],
  scene: SceneSequences,
  stage: SequenceStage,
  host: SequencePlayerHost,
): GameSequences {
  const byPath = new Map(modules.map(({ path, sequence }) => [path, sequence]))
  // A sub-sequence's Player binding plays the pawn too; overrides are the outer sequence's alone.
  const plain: Cast = { overrides: {}, pawn: scene.pawn }
  /** The Player bindings' tracks, worked out once a run for every play reading them as far. */
  const carried: PawnTracks = new WeakMap()
  const shaped = new Map<string, Sequence | null>()
  /** Each sequence cast plainly, only who plays what: made once a run however many nest it. */
  const shapes: SequenceLookup = path => {
    if (!shaped.has(path)) {
      const sequence = byPath.get(path)
      shaped.set(path, sequence ? castSequence(sequence, plain, false) : null)
    }
    return shaped.get(path) ?? null
  }
  /** Each sequence cast plainly, as a play nests it: carried as far as that play reads it. */
  const carriedTo =
    (reach: ReadonlyMap<string, Us>): SequenceLookup =>
    path => {
      const sequence = byPath.get(path)
      return sequence ? castSequence(sequence, plain, carried, reach.get(path)) : null
    }
  /**
   * Does what an end or an event's `then` names: takes the player to a scene, or plays a sequence
   * as `find` finds it, `who` naming in the log one the game lacks. What names nothing does
   * nothing.
   */
  const follow = (then: EventThen, who: string) => {
    if (then.kind === 'openScene') {
      if (then.travel) stage.loadScene(then.travel)
      return
    }
    if (!then.sequence) return
    const next = find(then.sequence)
    if (next) next.play()
    else host.log('warning', `${who}: the game has no sequence ${then.sequence} to play`)
  }

  /** The view every play lends its cuts through: of those asking for one, the play begun last. */
  const views = sharedView(host.view ?? host.world)
  // What a player moves, spawns and writes is known from the start; its Player bindings' keys
  // are carried into the pawn's frame at its first play — most of a game's are never played here —
  // over its own range, and each sequence it nests as far as its sections read it.
  const playerOf = ({ path, sequence, cast }: Casting, playback?: SequencePlayback) => {
    const view = views.lend()
    const player = createSequencePlayer(
      documentStemOf(path),
      castSequence(sequence, cast, false),
      { ...host, view },
      {
        nesting: { lookup: shapes, path },
        played: composed => {
          const nested = carriedTo(reachOf(composed))
          return composeSequence(castSequence(sequence, cast, carried), nested, [path])
        },
        playback,
        follow: (then, event) => follow(then, `${documentStemOf(path)} › ${event}`),
      },
    )
    // Its place among the plays asking for a cut is taken as its play begins.
    player.onCourse(course => (course === 'started' ? view.begin() : view.end()))
    return player
  }

  const staged: Staged[] = scene.players.flatMap(actor => {
    // Found as Map Check looks for it: its spaces and a leading slash aside.
    const played = playedSequenceOf(actor)
    if (!played) return []
    const { named, path } = played
    const sequence = path ? byPath.get(path) : undefined
    if (!path || !sequence) {
      host.log('warning', `${actor.name}: the game has no sequence ${named} to play`)
      return []
    }
    const casting = { path, sequence, cast: { overrides: actor.bindings ?? {}, pawn: scene.pawn } }
    return [{ ...casting, actor, player: playerOf(casting, playbackOf(actor)) }]
  })

  /**
   * Each sequence of the game on its own: what a script finds when no sequence player plays it.
   * One a sequence player plays is never found alone, so none is made for it.
   */
  const playedByActor = new Set(staged.map(one => one.path))
  const alone = modules.flatMap(({ path, sequence }) =>
    playedByActor.has(path) ? [] : [{ path, player: playerOf({ path, sequence, cast: plain }) }],
  )
  /** Every play of the run, `game.playSequence`'s as they come: each rewritten, each let go. */
  const players = new Set([...alone.map(one => one.player), ...staged.map(one => one.player)])

  const holds = {
    drive: counted(stage.drivePawn),
    controls: counted(stage.lockControls),
    pawn: counted(stage.hidePawn),
    hud: counted(stage.hideHud),
  }
  const pawnId = scene.pawn?.id ?? null
  const movesPawn = (player: SequencePlayer) => pawnId !== null && player.moves(pawnId)
  /** The plays begun since the last step: their skip key is heard from the next one. */
  const begun = new Set<SequencePlayer>()

  // `find`'s answers, made once, as Map Check reads them: a sequence player's sequence by path or
  // file name, then a sequence alone, then a sequence player by its own name.
  let found: (name: string) => SequenceHandle | null = sequenceFinder(
    [...staged, ...alone].map(({ path, player }) => ({ path, found: player.handle })),
    staged.map(({ actor, player }) => ({ name: actor.name, found: player.handle })),
  )
  const find = (name: string) => found(name)

  /** The plays a key skips, each by its key's name without the spaces around it, as an event's. */
  const skippable = new Map<SequencePlayer, string>()

  /**
   * A play holding what its settings ask while it plays, given back as it ends — however it ends —,
   * doing what follows its end once it has finished, `who` naming it in the log, and skipped by its
   * key. The pawn it moves is held whatever it asks.
   */
  const staging = (settings: SequencePlaySettings, player: SequencePlayer, who: string) => {
    // The pawn first: the body stands where the sequence left it before the controls come back.
    const held = [
      movesPawn(player) ? holds.drive : null,
      settings.lockControls ? holds.controls : null,
      settings.hidePlayer ? holds.pawn : null,
      settings.hideHud ? holds.hud : null,
    ].flatMap(hold => hold ?? [])
    const next = endOf(settings)
    player.onCourse(course => {
      if (course === 'started') {
        begun.add(player)
        for (const hold of held) hold.take()
        return
      }
      // What comes next first: a sequence played on holding the same keeps it held throughout.
      if (course === 'finished' && next) follow(next, who)
      for (const hold of held) hold.give()
    })
    const key = settings.skipKey?.trim()
    if (key) skippable.set(player, key)
  }

  for (const { actor, player } of staged) staging(actor, player, actor.name)
  // A sequence a script plays alone asks nothing, and holds the pawn it moves too.
  for (const { path, player } of alone) staging({}, player, documentStemOf(path))

  /** What stops the players waiting on an event from hearing it, once the game has begun. */
  let unhear: (() => void)[] = []
  /** The sequence players waiting on each trigger actor, in the scene's order. */
  const waiting = new Map<string, SequencePlayer[]>()
  for (const { actor, player } of staged)
    if (actor.when === 'trigger' && actor.trigger)
      waiting.set(actor.trigger, [...(waiting.get(actor.trigger) ?? []), player])
  /** Whether the game has begun (`start`), or the run was let go: either way, it begins no more. */
  let started = false

  /**
   * What `game.playSequence` finds by a name, in `find`'s order: a sequence player's sequence by
   * path or file name, its overrides kept, then a sequence alone cast plainly, then a sequence
   * player by its own name. Null once the run is over.
   */
  let named: ((name: string) => Casting | null) | null = sequenceFinder<Casting>(
    [...staged, ...modules.map(one => ({ ...one, cast: plain }))].map(one => ({
      path: one.path,
      found: one,
    })),
    staged.map(one => ({ name: one.actor.name, found: one })),
  )
  /** The play each sequence's last `game.playSequence` began, by the sequence's path. */
  const launched = new Map<string, SequencePlayer>()

  return {
    find,
    start() {
      if (started) return
      started = true
      // The name without the spaces around it, as Map Check reads it: the field keeps what is
      // typed.
      unhear = staged.flatMap(({ actor, player }) => {
        const event = actor.when === 'event' ? actor.event?.trim() : undefined
        return event ? [stage.on(event, () => player.handle.play())] : []
      })
      // Last, each one heard: what it holds is held from the game's first frame.
      for (const { actor, player } of staged)
        if ((actor.when ?? 'start') === 'start') player.handle.play()
    },
    launch(name, options, who = `game.playSequence('${name}')`) {
      // A script's `game` kept past the run plays nothing, and says nothing.
      if (!named) return null
      const asked = SequencePlaySettings.safeParse(options ?? {})
      if (!asked.success) {
        host.log('warning', `${who}: ${z.prettifyError(asked.error)}`)
        return null
      }
      const casting = named(name)
      if (!casting) {
        host.log('warning', `${who}: the game has no sequence ${name} to play`)
        return null
      }
      const before = launched.get(casting.path)
      if (before) {
        // Stopped first — or, asked by a listener of its end, its end told as it is let go —: what
        // it holds comes back with its course, then it is let go.
        before.handle.stop()
        before.dispose()
        players.delete(before)
        skippable.delete(before)
      }
      const player = playerOf(casting, playbackOf(asked.data))
      staging(asked.data, player, documentStemOf(casting.path))
      players.add(player)
      launched.set(casting.path, player)
      player.handle.play()
      return player.handle
    },
    triggers: new Set(waiting.keys()),
    entered(id) {
      for (const player of waiting.get(id) ?? []) player.handle.play()
    },
    step() {
      for (const [player, key] of skippable)
        if (!begun.has(player) && stage.pressed(key)) player.finish()
      begun.clear()
      for (const player of players) player.rewrite()
    },
    dispose() {
      started = true
      for (const off of unhear) off()
      unhear = []
      // Given back first: the game goes on without what they held, the players stopped or not —
      // the game's camera at once, before each player gives its cut back.
      views.release()
      for (const hold of Object.values(holds)) hold.release()
      for (const player of players) player.dispose()
      // Let go: a script's `game` kept past the run holds none of them.
      players.clear()
      skippable.clear()
      launched.clear()
      found = () => null
      named = null
      waiting.clear()
      begun.clear()
    },
  }
}
