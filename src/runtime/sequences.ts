import { z } from 'zod'
import type { Camera, SequenceView } from 'trillion3d'
import type { SequenceHandle } from '@game'
import type { StartSequence } from '@/model/gameMode'
import { SequencePlaySettings, type ActorOf, type SceneTravel } from '@/model/level'
import { documentStemOf } from '@/model/project'
import type { EventThen, Sequence, SequenceBinding } from '@/model/sequence'
import { sequenceOf } from '@/model/sequenceFile'
import { playedSequenceOf, sequenceFinder } from '@/model/sequencePlayer'
import { cachedOn } from '@/engines/core/cachedOn'
import { listeners } from '@/helpers/listeners'
import { messageOf } from '@shared/guards'
import type { Us } from '@shared/domain/time'
import type { DocumentSource } from './build'
import { createBlendCamera, type BlendCamera, type ShotBlend } from './cutBlend'
import { composeSequence, type ComposedSequence, type SequenceLookup } from './sequenceCompose'
import { carriedTrack, type AvatarFrame } from './sequenceAvatarFrame'
import { guarded, type ScriptLog } from './scripting'
import {
  createSequencePlayer,
  type SequencePlayer,
  type SequencePlayerHost,
} from './sequencePlayer'
import { ONCE, type SequencePlayback } from './sequenceSpec'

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
   * project path, else a play the game runs of it on its own — carried in from the scene before,
   * the start sequence's —, else that sequence played on its own; else the sequence player of that
   * name, then the one a play carried in was the play of.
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
   * The game begins, its scripts' `onStart` next: the plays the run before carried over play on
   * (`SequenceCarry`) — one of a sequence a sequence player starts with the scene goes on as that
   * player's play —, then the sequence players that start with the scene play from here, those
   * waiting on an event hear the bus, and the game's start sequence plays, at the first run to
   * begin. Never before: the world's frames run while the scene loads (its scripts compile), and
   * would play a start sequence — and pass its events — before the player sees the game. Once a
   * run; nothing once it is let go.
   */
  start(): void
  /** The trigger actors whose entry starts a sequence player of the scene. */
  readonly triggers: ReadonlySet<string>
  /** The player entered the trigger actor `id`: the sequence players waiting on it play. */
  entered(id: string): void
  /**
   * After the scripts and the rig, `seconds` after the last: what the sequences write stands, as
   * the game's last word — a cut on air over a camera they put there, which comes back after it,
   * each cut camera aimed —; a sequence player's skip key pressed this frame ends its play — one
   * begun before this frame: the press that began it, a script hearing the same key, skips nothing.
   */
  step(seconds: number): void
  /**
   * The run is let go, every play with it; what of them carries over a change of scene is noted
   * first, for the next run (`SequenceCarry`) — by a run that began only.
   */
  dispose(): void
}

/**
 * Where a play comes from, which it keeps carried over from scene to scene: the same film going
 * on, whatever scene it is in.
 */
type PlayOrigin = {
  /** Its sequence, by project path. */
  path: string
  /**
   * Begun by the game or a script — `game.playSequence`, the start sequence —, not by a Sequence
   * Player: a later `game.playSequence` of its sequence replaces it.
   */
  launched: boolean
  /** The binding overrides it played with, in the scene it was begun in. */
  overrides: Readonly<Record<string, string>>
  /** The scene it was begun in (`SceneSequences.scene`), whose actors it plays again back there. */
  from?: string | null
}

/**
 * A play carried over a change of scene (`carryOver`), as the run it played in ended: the next run
 * plays it on from there.
 */
export type CarriedPlay = PlayOrigin & {
  /** How it plays, of its Sequence Player or its call: nothing else of either. */
  settings: SequencePlaySettings
  /** What names it in the log: its Sequence Player, else its sequence's file name. */
  who: string
  /** Seconds into its playback range its head stood at. */
  time: number
  /** Whether it played, or stood paused by a script. */
  playing: boolean
  /** Whether the events standing exactly on its head were told: then they are not again. */
  told: boolean
}

/**
 * What the game holds of its sequences across its changes of scene, handed to each run of a scene
 * (`createGameSequences`): its start sequence, which the first run to begin takes and plays, and
 * the plays the run that ended last carried over, which the next to begin takes and plays on, on
 * its own actors and through its own view, each run's parts going with it. A run ending writes
 * back what it carries over.
 */
export type SequenceCarry = {
  opening: StartSequence | null
  carried: readonly CarriedPlay[]
}

/** What a sequence player does to the game while it plays, and what it reads of the game. */
export type SequenceStage = {
  /** The player's controls at rest (true), or given back. */
  lockControls(locked: boolean): void
  hideAvatar(hidden: boolean): void
  /** The HUD's texts and messages hidden (true), or shown again; the interfaces stay. */
  hideHud(hidden: boolean): void
  /**
   * A play moves the avatar (true) — a Player binding's transform —: the body follows where it
   * puts the avatar, paused or playing, until the last that did has ended (false), then goes on
   * from there.
   */
  driveAvatar(driven: boolean): void
  /** Whether a key went down this frame (`game.input.pressed`). */
  pressed(key: string): boolean
  /** Hears an event of the game's bus; answers what stops hearing it. */
  on(event: string, listener: () => void): () => void
  /** Takes the player to another scene, as a trigger's change of scene does. */
  loadScene(travel: SceneTravel): void
  /**
   * The camera a blend on air reads beneath its shot — the game's, or the cut of a play beneath —,
   * null once none does: the game's, the rig keeps stepping under the blend (`PlayerRig.underBlend`).
   */
  blendReads(camera: Camera | null): void
}

/** The actor the player plays, which a Player binding drives. */
export type SceneAvatar = {
  /** Its actor id: the Player Start walked under, the vehicle driven. */
  id: string
  /**
   * Where a Player binding keyed on the actor `standInId` was keyed (`avatarFrameOf`); null where
   * its keys are the avatar's as they are.
   */
  frameOf(standInId: string): AvatarFrame | null
}

/** The scene's sequence players, and the actor its player plays, which a Player binding drives. */
export type SceneSequences = {
  players: readonly ActorOf<'sequencePlayer'>[]
  /** Null without an avatar. */
  avatar: SceneAvatar | null
  /**
   * The scene, as the game knows it — its project path, null for the level given without one —:
   * a play carried back into the scene it was begun in plays its actors as it did. Absent, none
   * is known to be begun here.
   */
  scene?: string | null
}

/** Who plays a sequence's parts in a scene: the actors standing in for its bindings, the avatar. */
type Cast = { overrides: Readonly<Record<string, string>>; avatar: SceneAvatar | null }

/**
 * Each Player binding's tracks as the avatar plays them (`castSequence`), by binding, then by how far
 * on its clock they are carried.
 */
type AvatarTracks = WeakMap<SequenceBinding, Map<Us, SequenceBinding['tracks']>>

/**
 * `sequence` with each binding on the actor that plays it in this scene: the player's avatar for a
 * Player binding — its transform keys carried from its stand-in's frame into the avatar's, up to
 * `until` on its clock (its end; further where a section of another plays it past it); none
 * without an avatar, its tracks then playing nothing —, the actor a sequence player puts in its
 * place, else its own. A binding played by another actor spawns nothing, and the camera cuts
 * follow the camera they named. `carried` keeps the Player bindings' tracks once worked out as far
 * as `until`: the avatar of a run is one, every play reading a sequence as far shares them. `false`:
 * the keys are left as keyed — who plays what, what it moves, spawns and writes, without the work
 * of carrying them.
 */
export function castSequence(
  sequence: Sequence,
  { overrides, avatar }: Cast,
  carried: AvatarTracks | false = new WeakMap(),
  until: Us = sequence.end,
): Sequence {
  const moved = new Map<string, string>()
  let recast = false
  const range = { start: sequence.start, end: until, fps: sequence.fps }
  /** A Player binding's tracks as the avatar plays them: carried from its stand-in's frame. */
  const avatarTracks = (binding: SequenceBinding): SequenceBinding['tracks'] => {
    if (!carried) return binding.tracks
    const byReach = cachedOn(carried, binding, () => new Map<Us, SequenceBinding['tracks']>())
    const kept = byReach.get(until)
    if (kept) return kept
    const frame = avatar?.frameOf(binding.actorId) ?? null
    const tracks = frame
      ? binding.tracks.map(track =>
          track.property === 'transform' ? carriedTrack(track, frame, range) : track,
        )
      : binding.tracks
    byReach.set(until, tracks)
    return tracks
  }
  const bindings = sequence.bindings.flatMap(binding => {
    const to = binding.player ? (avatar?.id ?? null) : overrides[binding.id] || binding.actorId
    if (!binding.player && to === binding.actorId) return [binding]
    recast = true
    if (to === null) return []
    moved.set(binding.actorId, to)
    const { spawn: _spawn, ...possessed } = binding
    const tracks = binding.player ? avatarTracks(binding) : possessed.tracks
    return [{ ...possessed, actorId: to, tracks }]
  })
  if (!recast) return sequence
  const cuts = sequence.cuts.map(cut => {
    const to = moved.get(cut.cameraId)
    return to ? { ...cut, cameraId: to } : cut
  })
  // What it carries hung under an actor another plays hangs under that one: a camera on the rail
  // of the scene put in the place of the sequence's own.
  const hung = bindings.map(binding => {
    const to = binding.spawn?.parentId ? moved.get(binding.spawn.parentId) : undefined
    return to && binding.spawn ? { ...binding, spawn: { ...binding.spawn, parentId: to } } : binding
  })
  return { ...sequence, bindings: hung, cuts }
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

/** How a sequence player plays its sequence: each setting it leaves out at its default (`ONCE`). */
const playbackOf = (settings: SequencePlaySettings): SequencePlayback => ({
  loop: settings.loop ?? ONCE.loop,
  playRate: settings.playRate ?? ONCE.playRate,
  pauseAtEnd: settings.pauseAtEnd ?? ONCE.pauseAtEnd,
})

/** `from`'s `key`, where it holds one, written on `to`. */
const copySetting = <K extends keyof SequencePlaySettings>(
  to: SequencePlaySettings,
  from: SequencePlaySettings,
  key: K,
) => {
  if (from[key] !== undefined) to[key] = from[key]
}

/** Of a Sequence Player, or a call's settings, only how it plays: what a carried play keeps. */
function playSettingsOf(from: SequencePlaySettings): SequencePlaySettings {
  const kept: SequencePlaySettings = {}
  for (const key of SequencePlaySettings.keyof().options) copySetting(kept, from, key)
  return kept
}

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
  /**
   * The view of the play replacing this one's (`relaunch`): what this one's cut puts on air moves
   * to it — its shot, or its blend held where it stands —, kept on air until the new play's own
   * takes its place, and this one gives back nothing more.
   */
  handOn(): Lent
  /** Where its play's blends come from: the blend its cuts ask at its head (`shotBlends`). */
  blendBy(blend: () => ShotBlend | null): void
}

/**
 * A view lent to a play, and `back`, the camera it gives back for the play it replaces — whose cut
 * it holds on air until its sequence has written where it stands —; null when it replaces none.
 */
type Lent = { view: LentView; back: Camera | null }

/**
 * The view the game's sequences share, as the reference editor's: each play lends its cuts through
 * a view of its own (`lend`), and of the plays asking for a cut the one begun last has the view —
 * an earlier one's cut back on air once it gives back, the game's own camera once none asks. A
 * play keeps its place for its whole play: its later shots, its sequence made again, a hold at its
 * end never put it before one begun after it; the play replacing it takes its cut on (`handOn`).
 * While a play asks for a cut the view is its: a camera the game puts on air meanwhile (a script's
 * `game.world.camera`) is the game's own from then on, the one that comes back, and the cut goes
 * back on air by the frame's end (`keep`). The engine's camera cut track puts its shot on its view
 * at every frame: two plays on the one view put their cameras on air in turn, twice a frame, the
 * character re-pointed at each (`controls.follow`). The engine cuts at once: while a shot of the
 * play on air eases, its blend is put on air instead — one camera, `blender`, posed between the
 * shot and the camera it eases with as they stand at each frame (`blend`) —, and the shot once
 * the ease is over. The camera a blend reads beneath the shot is told to `reads` as it changes,
 * null once none is: the game's, its rig keeps stepping it, so the blend leaves from and comes
 * back to a camera following the player. A sequence's tab previews through one too
 * (`sequencePreview.ts`): it blends alike.
 */
export function sharedView(
  view: SequenceView,
  blender: BlendCamera,
  reads?: (camera: Camera | null) => void,
) {
  /**
   * Each play's place — the later its play began, the higher —, whether that play runs, and the
   * blend its cuts ask at its head.
   */
  type Lender = { turn: number; playing: boolean; blend: (() => ShotBlend | null) | null }
  let turns = 0
  /** The camera each play asking for a cut asks. */
  const asking = new Map<Lender, Camera>()
  /** The game's camera — on air before the first ask, or put there over a cut since —; null
   *  while none asks. */
  let own: Camera | null = null
  /** Every camera that was the game's: what a play gives back is one, whichever it read. */
  const owned = new WeakSet<Camera>()
  const ownIs = (camera: Camera) => {
    own = camera
    owned.add(camera)
  }
  /** The camera last put on air, and the play whose cut it shows. */
  let shown: Camera | null = null
  let shownBy: Lender | null = null
  /** The play asking for a cut that began last, `except` aside. */
  const latest = (except?: Lender): Lender | null => {
    let last: Lender | null = null
    for (const one of asking.keys())
      if (one !== except && (!last || one.turn > last.turn)) last = one
    return last
  }
  /** The camera under `lender`'s cut: the cut of the play asking before it, else the game's. */
  const beneath = (lender: Lender): Camera | null => {
    const under = latest(lender)
    return (under && asking.get(under)) ?? own
  }
  /** The camera a blend on air reads beneath its shot, as `reads` was last told. */
  let read: Camera | null = null
  const readIs = (camera: Camera | null) => {
    if (camera === read) return
    read = camera
    reads?.(camera)
  }
  /** Puts `lender`'s cut on air: `asked`, or its blend while one of its shots eases. */
  const put = (lender: Lender, asked: Camera) => {
    const blend = lender.blend?.() ?? null
    const other = blend && (blend.other ?? beneath(lender))
    const under = blend && other !== blend.shot ? other : null
    const camera =
      blend && under
        ? blend.weight > 0
          ? blender.pose(under, blend.shot, blend.weight)
          : under
        : (blend?.shot ?? asked)
    readIs(under)
    if (view.camera !== camera) view.camera = camera
    shown = camera
    shownBy = lender
  }
  const show = () => {
    // Put on air over a cut since the last change, by the game: its camera now.
    if (shown && view.camera !== shown) ownIs(view.camera)
    const last = latest()
    const camera = last && asking.get(last)
    if (last && camera) return put(last, camera)
    readIs(null)
    if (own && view.camera !== own) view.camera = own
    own = shown = shownBy = null
  }
  const lent = (lender: Lender): LentView => ({
    // A play asking nothing reads the camera it would give back: the game's own.
    get camera() {
      return asking.get(lender) ?? own ?? view.camera
    },
    set camera(next: Camera) {
      const asks = asking.has(lender)
      // The game's camera, as the play read it before asking: given back, the play asks nothing
      // more; written while it asks nothing, nothing changes.
      if (owned.has(next) || (!asks && next === view.camera)) {
        if (!asks) return
        asking.delete(lender)
      } else {
        if (!own) ownIs(view.camera)
        // A sequence sought while it does not play — never played, stopped or ended — takes its
        // place as it starts asking, as a play begun then would.
        if (!asks && !lender.playing) lender.turn = ++turns
        asking.set(lender, next)
      }
      show()
    },
    begin() {
      lender.turn = ++turns
      lender.playing = true
      // Played again holding a cut — paused at its end, or the one of the play it replaces — under
      // a later play's: that shot is not put on air for the frame before its first; that one asks
      // in its new place.
      const held = asking.get(lender)
      if (held && (shownBy !== lender || view.camera !== shown)) {
        asking.delete(lender)
        show()
      }
    },
    end() {
      lender.playing = false
    },
    handOn() {
      // In this one's place until its play begins and takes one of its own.
      const heir: Lender = { turn: lender.turn, playing: false, blend: null }
      const asked = asking.get(lender)
      if (!asked) return { view: lent(heir), back: null }
      asking.delete(lender)
      // A blend under way is held, never its shot put on air for the frames the new play is made.
      asking.set(heir, shownBy === lender && shown ? shown : asked)
      if (shownBy === lender) shownBy = heir
      return { view: lent(heir), back: own }
    },
    blendBy(blend) {
      lender.blend = blend
    },
  })
  return {
    lend: (): LentView => lent({ turn: 0, playing: false, blend: null }),
    /**
     * Once a frame, after the scripts: a camera the game put on air over the cut since is its own,
     * and the cut goes back on air — written only then.
     */
    keep() {
      if (shown && view.camera !== shown) show()
    },
    /**
     * Once a frame, after the plays wrote it: a blend of the cut on air posed where its cameras
     * stand now, begun as an ease out begins, its shot put on air once it is over — nothing
     * written once settled.
     */
    blend() {
      if (shown && view.camera !== shown) return show()
      const asked = shownBy && asking.get(shownBy)
      if (shownBy?.blend && asked) put(shownBy, asked)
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
 * The host of a play carried in from the scene before: of this scene's actors it plays the avatar
 * alone — its bindings to the scene it left play nothing, an actor here sharing an id neither —,
 * besides the actors it carries, built here.
 */
function carriedInHost(host: SequencePlayerHost, avatarId: string | null): SequencePlayerHost {
  const own = new Set<string>()
  const here = (id: string) => id === avatarId || own.has(id)
  const { spawn } = host
  return {
    ...host,
    bound: id => (here(id) ? host.bound(id) : null),
    model: id => (here(id) ? host.model(id) : null),
    ...(spawn && {
      spawn: (actor, parent) => {
        const built = spawn(actor, parent)
        if (!built) return null
        own.add(actor.id)
        return {
          ...built,
          remove: () => {
            own.delete(actor.id)
            built.remove()
          },
        }
      },
    }),
  }
}

/** A still sequence (`stillSequences`): its handle, how it plays — its last launch's settings, else
 *  its Sequence Player's —, and who hears its end. */
type Still = {
  handle: SequenceHandle
  settings: SequencePlaySettings
  finished: ReturnType<typeof listeners<void>>
}

/**
 * The sequences of a run whose project switches the animation off: none plays and none is asked of
 * the engine (`animation.sequence`). Whatever a script, a button or an end names answers a still
 * handle, silently — nothing thrown, nothing said, never null —, one per name for the run, which
 * keeps what a script sets on it (`loop`) and changes nothing by it: at rest, no time, no length,
 * never playing. Nothing waits for ever on a module that is off: played, launched or skipped, it
 * ends at the next step — never during the call, so a listener added after `play` hears it —, its
 * `onFinished` listeners told and then what the settings of its last launch ask at its end done (a
 * scene opened, a sequence played, which ends the same way a step later). A Sequence Player of the
 * scene (`scene.players`, its sequence taken out with the animation) answers by its own name with
 * its own settings, and ends so too where it would play: as the game begins, as its trigger is
 * entered, as its event is heard. As the game begins, the plays a scene before carried over and
 * the game mode's start sequence (`carry`) end so too, each taken out of the carry.
 */
export function stillSequences(
  scene: Pick<SceneSequences, 'players'>,
  stage: Pick<SequenceStage, 'loadScene' | 'on'>,
  log: ScriptLog,
  carry: SequenceCarry = { opening: null, carried: [] },
): GameSequences {
  /** The scene's Sequence Players by their own name, as `stillOf` keys a name. */
  const players = new Map(scene.players.map(actor => [documentStemOf(actor.name), actor]))
  /** Each name's, made at its first ask; by file name, as a path or its file name finds it. */
  const stills = new Map<string, Still>()
  /** The ones whose end is told at the next step. */
  const ending = new Set<Still>()
  /** Once the game began here (`start`), once let go (`dispose`). */
  let begun = false
  let over = false
  const end = (still: Still) => {
    if (!over) ending.add(still)
  }
  const stillOf = (name: string): Still => {
    const key = documentStemOf(name)
    const kept = stills.get(key)
    if (kept) return kept
    const finished = listeners()
    const player = players.get(key)
    const still: Still = {
      settings: player ? playSettingsOf(player) : {},
      finished,
      handle: {
        name: key,
        playing: false,
        time: 0,
        duration: 0,
        // Taken and kept, changing nothing: a script setting it reads back what it set.
        loop: false,
        play: () => end(still),
        pause: () => {},
        // Ended without finishing: its end, asked since the last step, is told no more.
        stop: () => void ending.delete(still),
        seek: () => {},
        skip: () => end(still),
        onFinished: listener => finished.on(() => guarded(`${key}.onFinished`, listener, log)),
      },
    }
    stills.set(key, still)
    return still
  }
  /** `name` played with `settings` — a call's, the start sequence's, a carried play's. */
  const launched = (name: string, settings: SequencePlaySettings): SequenceHandle => {
    const still = stillOf(name)
    still.settings = settings
    end(still)
    return still.handle
  }
  /** A Sequence Player of the scene, where it would play: ended. */
  const played = (actor: ActorOf<'sequencePlayer'>) => end(stillOf(actor.name))
  /** The Sequence Players waiting on each trigger actor. */
  const waiting = new Map<string, ActorOf<'sequencePlayer'>[]>()
  for (const actor of scene.players)
    if (actor.when === 'trigger' && actor.trigger)
      waiting.set(actor.trigger, [...(waiting.get(actor.trigger) ?? []), actor])
  /** What stops the players waiting on an event from hearing it. */
  let unhear: (() => void)[] = []
  return {
    find: name => stillOf(name).handle,
    launch: (name, options) => {
      // An option that is no setting plays as none were given: nothing is said while it is off.
      const asked = SequencePlaySettings.safeParse(options ?? {})
      return launched(name, asked.success ? asked.data : {})
    },
    start() {
      if (begun || over) return
      begun = true
      const { opening, carried } = carry
      carry.opening = null
      carry.carried = []
      for (const play of carried) launched(play.path, play.settings)
      // The name without the spaces around it, as the game's own players hear it.
      unhear = scene.players.flatMap(actor => {
        const event = actor.when === 'event' ? actor.event?.trim() : undefined
        return event ? [stage.on(event, () => played(actor))] : []
      })
      for (const actor of scene.players) if ((actor.when ?? 'start') === 'start') played(actor)
      // Last, as the game's own: what its end asks is asked after the scene's.
      if (opening) {
        const { sequence, ...settings } = opening
        launched(sequence, settings)
      }
    },
    triggers: new Set(waiting.keys()),
    entered(id) {
      for (const actor of waiting.get(id) ?? []) played(actor)
    },
    step() {
      // Those asked now — by a listener, by an end — end at the step after.
      const now = [...ending]
      ending.clear()
      for (const still of now) {
        still.finished.emit()
        const next = endOf(still.settings)
        if (next?.kind === 'openScene') {
          if (next.travel) stage.loadScene(next.travel)
        } else if (next?.sequence) stillOf(next.sequence).handle.play()
      }
    },
    dispose() {
      over = true
      for (const off of unhear) off()
      unhear = []
      waiting.clear()
      ending.clear()
      for (const still of stills.values()) still.finished.clear()
      stills.clear()
    },
  }
}

/**
 * The sequences of one run of a scene, each on the engine's own sequence player: every sequence of
 * the game on its own, for a script, each sequence player of the scene, an independent play
 * with its own settings and binding overrides, and each play a script begins with its own
 * (`launch`). Nothing plays before the game begins (`start`): one that starts with the scene plays
 * from the game's first frame; one waiting on a trigger or an event plays each time it comes.
 * While one plays, it holds what it asks of the game — the controls, the avatar, the HUD —, and gives
 * them back as it ends. An event passed does what its `then` says, as an end does. A play that
 * carries over a change of scene is noted in `carry` as the run ends, and played on by the next.
 */
export function createGameSequences(
  modules: readonly SequenceModule[],
  scene: SceneSequences,
  stage: SequenceStage,
  host: SequencePlayerHost,
  carry: SequenceCarry = { opening: null, carried: [] },
): GameSequences {
  const byPath = new Map(modules.map(({ path, sequence }) => [path, sequence]))
  // A sub-sequence's Player binding plays the avatar too; overrides are the outer sequence's alone.
  const plain: Cast = { overrides: {}, avatar: scene.avatar }
  /** The Player bindings' tracks, worked out once a run for every play reading them as far. */
  const carried: AvatarTracks = new WeakMap()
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

  /** The camera on air while a cut eases, one for the run. */
  const blender = createBlendCamera(host.engine)
  /** The view every play lends its cuts through: of those asking for one, the play begun last. */
  const views = sharedView(host.view ?? host.world, blender, camera => stage.blendReads(camera))
  /** The view each play lends its cuts through: the one replacing it takes its cut on. */
  const viewOf = new WeakMap<SequencePlayer, LentView>()
  const avatarId = scene.avatar?.id ?? null
  // What a player moves, spawns and writes is known from the start; its Player bindings' keys
  // are carried into the avatar's frame at its first play — most of a game's are never played here —
  // over its own range, and each sequence it nests as far as its sections read it. One carried in
  // from the scene before plays of this one the avatar alone. One replacing another lends its cuts
  // through the view that other handed on (`lent`), and gives back the materials that other kept on
  // once its own are on (`handedMaterials`).
  const playerOf = (
    { path, sequence, cast }: Casting,
    playback?: SequencePlayback,
    carriedIn = false,
    { view, back }: Lent = { view: views.lend(), back: null },
    handedMaterials?: () => void,
  ) => {
    const player = createSequencePlayer(
      documentStemOf(path),
      castSequence(sequence, cast, false),
      { ...(carriedIn ? carriedInHost(host, avatarId) : host), view },
      {
        nesting: { lookup: shapes, path },
        played: composed => {
          // Only a Player binding is carried into the avatar's frame: without one — none keyed, or
          // no avatar to play it —, what was composed plays as it is.
          const { passes } = composed
          if (!passes.some(pass => pass.sequence.bindings.some(binding => binding.player)))
            return composed
          const nested = carriedTo(reachOf(composed))
          return composeSequence(castSequence(sequence, cast, carried), nested, [path])
        },
        playback,
        follow: (then, event) => follow(then, `${documentStemOf(path)} › ${event}`),
        handedOn: back,
        handedMaterials,
      },
    )
    // Its place among the plays asking for a cut is taken as its play begins.
    player.onCourse(course => (course === 'started' ? view.begin() : view.end()))
    view.blendBy(() => player.blend())
    viewOf.set(player, view)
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
    const casting = {
      path,
      sequence,
      cast: { overrides: actor.bindings ?? {}, avatar: scene.avatar },
    }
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
    drive: counted(stage.driveAvatar),
    controls: counted(stage.lockControls),
    avatar: counted(stage.hideAvatar),
    hud: counted(stage.hideHud),
  }
  const movesAvatar = (player: SequencePlayer) => avatarId !== null && player.moves(avatarId)
  /** The plays begun since the last step: their skip key is heard from the next one. */
  const begun = new Set<SequencePlayer>()
  /** The plays running that carry over a change of scene, with what the next run plays them by. */
  const carrying = new Map<SequencePlayer, Omit<CarriedPlay, 'time' | 'playing' | 'told'>>()

  /**
   * The plays the game runs on its own — carried in from the scene before, the start sequence's —,
   * as they begin: each by its sequence's path and, carried in as a Sequence Player's play, by that
   * player's name.
   */
  const runs = new Map<SequencePlayer, { path: string; name: string | null }>()
  // `find`'s answers, as Map Check reads them: a sequence player's sequence by path or file name,
  // then a play the game runs, then a sequence alone, then a sequence player by its own name, then
  // the one a play carried in was the play of. Made again as the game's own plays come and go.
  const finder = () => {
    const own = [...runs].map(([player, run]) => ({ ...run, player }))
    return sequenceFinder(
      [...staged, ...own, ...alone].map(({ path, player }) => ({ path, found: player.handle })),
      [
        ...staged.map(({ actor, player }) => ({ name: actor.name, found: player.handle })),
        ...own.flatMap(({ name, player }) => (name ? [{ name, found: player.handle }] : [])),
      ],
    )
  }
  let found: (name: string) => SequenceHandle | null = finder()
  const find = (name: string) => found(name)
  /** `player`, a play the game runs on its own, answers `find` (`runs`). */
  const answering = (player: SequencePlayer, run: { path: string; name: string | null }) => {
    runs.set(player, run)
    found = finder()
  }

  /** The plays a key skips, each by its key's name without the spaces around it, as an event's. */
  const skippable = new Map<SequencePlayer, string>()

  /** Where a play begun in this run comes from. */
  const originHere = (path: string, overrides: Cast['overrides'], launched: boolean) => ({
    path,
    launched,
    overrides,
    from: scene.scene,
  })

  /**
   * A play holding what its settings ask while it plays, given back as it ends — however it ends —,
   * doing what follows its end once it has finished, `who` naming it in the log, skipped by its
   * key, and noted to carry over a change of scene while it runs, where its settings ask, with how
   * it plays and where it comes from (`origin`). The avatar it moves is held whatever it asks.
   */
  const staging = (
    settings: SequencePlaySettings,
    player: SequencePlayer,
    who: string,
    origin: PlayOrigin,
  ) => {
    // The avatar first: the body stands where the sequence left it before the controls come back.
    const held = [
      movesAvatar(player) ? holds.drive : null,
      settings.lockControls ? holds.controls : null,
      settings.hidePlayer ? holds.avatar : null,
      settings.hideHud ? holds.hud : null,
    ].flatMap(hold => hold ?? [])
    const next = endOf(settings)
    const carries = settings.carryOver
      ? { ...origin, settings: playSettingsOf(settings), who }
      : null
    player.onCourse(course => {
      if (course === 'started') {
        begun.add(player)
        if (carries) carrying.set(player, carries)
        for (const hold of held) hold.take()
        return
      }
      carrying.delete(player)
      // What comes next first: a sequence played on holding the same keeps it held throughout.
      if (course === 'finished' && next) follow(next, who)
      for (const hold of held) hold.give()
    })
    const key = settings.skipKey?.trim()
    if (key) skippable.set(player, key)
  }

  for (const { actor, player, path, cast } of staged)
    staging(actor, player, actor.name, originHere(path, cast.overrides, false))
  // A sequence a script plays alone asks nothing, and holds the avatar it moves too.
  for (const { path, player } of alone)
    staging({}, player, documentStemOf(path), originHere(path, {}, false))

  /** What stops the players waiting on an event from hearing it, once the game has begun. */
  let unhear: (() => void)[] = []
  /** The sequence players waiting on each trigger actor, in the scene's order. */
  const waiting = new Map<string, SequencePlayer[]>()
  for (const { actor, player } of staged)
    if (actor.when === 'trigger' && actor.trigger)
      waiting.set(actor.trigger, [...(waiting.get(actor.trigger) ?? []), player])
  /**
   * Where the run stands: `running` once the game began here (`start`), taking what `carry` held —
   * only then does it write `carry` back —; `over` once let go, beginning no more.
   */
  let phase: 'waiting' | 'running' | 'over' = 'waiting'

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
  /**
   * The play each sequence's last `game.playSequence` began, by the sequence's path — the game's
   * start sequence, and a play carried in that a call had begun, count as one.
   */
  const launched = new Map<string, SequencePlayer>()

  /**
   * A new play of `casting`, staged with `settings` as coming from `origin`, among the run's plays;
   * `carriedIn`, `lent` and `handedMaterials` as `playerOf` takes them.
   */
  const playOf = (
    casting: Casting,
    settings: SequencePlaySettings,
    who: string,
    origin: PlayOrigin,
    carriedIn = false,
    lent?: Lent,
    handedMaterials?: () => void,
  ): SequencePlayer => {
    const player = playerOf(casting, playbackOf(settings), carriedIn, lent, handedMaterials)
    staging(settings, player, who, origin)
    players.add(player)
    return player
  }

  /**
   * A new play the game or a script begins (`playOf`), made once the play `launched` holds for its
   * sequence is stopped and let go, in `launched` in its place.
   */
  const relaunch = (
    casting: Casting,
    settings: SequencePlaySettings,
    who: string,
    origin: PlayOrigin,
    carriedIn = false,
  ): SequencePlayer => {
    const { path } = casting
    const before = launched.get(path)
    // Its cut handed on to the new play, as a sequence made again hands its own on: the game's
    // camera is never put on air between the two, the character re-pointed at it.
    const lent = before && viewOf.get(before)?.handOn()
    // Its meshes' materials of their own likewise, kept on until the new play has put its own on.
    const materials = before?.keepMaterials()
    if (before) {
      // Stopped first — or, asked by a listener of its end, its end told as it is let go —: what
      // it holds comes back with its course, then it is let go.
      before.handle.stop()
      before.dispose()
      players.delete(before)
      skippable.delete(before)
      if (runs.delete(before)) found = finder()
    }
    const player = playOf(casting, settings, who, origin, carriedIn, lent, materials)
    launched.set(path, player)
    return player
  }

  /**
   * The game mode's start sequence, begun at once: one of the game's sequences by its path or file
   * name, as Map Check looks for it — never a sequence player of the scene by its own name.
   */
  const playOpening = ({ sequence, ...settings }: StartSequence) => {
    const module = sequenceFinder(
      modules.map(one => ({ path: one.path, found: one })),
      [],
    )(sequence)
    if (!module) {
      host.log(
        'warning',
        `The start sequence of the game mode: the game has no sequence ${sequence} to play`,
      )
      return
    }
    const { path } = module
    const player = relaunch(
      { ...module, cast: plain },
      settings,
      documentStemOf(path),
      originHere(path, {}, true),
    )
    answering(player, { path, name: null })
    player.handle.play()
  }

  /**
   * A play the run before carried over, played on from where its head stood, its holds taken
   * again, as where it comes from says: back in the scene it was begun in, its actors there as they
   * stood in for it; elsewhere, no binding overrides, of this scene the avatar alone
   * (`carriedInHost`). One a call began stays the call's (`launched`).
   */
  const playOn = (play: CarriedPlay) => {
    const { path, settings, who, launched: byCall, overrides, from } = play
    const sequence = byPath.get(path)
    if (!sequence) return
    const home = from !== undefined && from === scene.scene
    const casting = { path, sequence, cast: home ? { overrides, avatar: scene.avatar } : plain }
    const origin = { path, launched: byCall, overrides, from }
    const player = (byCall ? relaunch : playOf)(casting, settings, who, origin, !home)
    answering(player, { path, name: byCall ? null : who })
    player.resume(play.time, play.playing, play.told)
  }

  return {
    find,
    start() {
      if (phase !== 'waiting') return
      phase = 'running'
      const { opening, carried: carriedOver } = carry
      carry.opening = null
      carry.carried = []
      // A carried play of a sequence a sequence player starts with the scene goes on as that
      // player's play — its head taken on, the scene's own settings and actors —: one play.
      const startsHere = staged.filter(({ actor }) => (actor.when ?? 'start') === 'start')
      const heads = new Map<Staged, CarriedPlay>()
      for (const play of carriedOver) {
        const own = startsHere.find(one => one.path === play.path && !heads.has(one))
        // The others first, begun before the scene's own: one of those that cuts, begun after, has
        // the view.
        if (own) heads.set(own, play)
        else playOn(play)
      }
      // The name without the spaces around it, as Map Check reads it: the field keeps what is
      // typed.
      unhear = staged.flatMap(({ actor, player }) => {
        const event = actor.when === 'event' ? actor.event?.trim() : undefined
        return event ? [stage.on(event, () => player.handle.play())] : []
      })
      // Last, each one heard: what it holds is held from the game's first frame.
      for (const one of startsHere) {
        const head = heads.get(one)
        if (head) one.player.resume(head.time, head.playing, head.told)
        else one.player.handle.play()
      }
      // After the scene's, as the reference's game mode begins play after the level's actors:
      // begun last, its cuts have the view.
      if (opening) playOpening(opening)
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
      const { path, cast } = casting
      const player = relaunch(
        casting,
        asked.data,
        documentStemOf(path),
        originHere(path, cast.overrides, true),
      )
      player.handle.play()
      return player.handle
    },
    triggers: new Set(waiting.keys()),
    entered(id) {
      for (const player of waiting.get(id) ?? []) player.handle.play()
    },
    step(seconds) {
      // First: a camera the scripts put on air over a cut this frame is the game's from now on.
      views.keep()
      for (const [player, key] of skippable)
        if (!begun.has(player) && stage.pressed(key)) player.finish()
      begun.clear()
      for (const player of players) player.rewrite(seconds)
      // Last: a blend posed between its cameras where the frame left them.
      views.blend()
    },
    dispose() {
      // Noted before anything is let go: where each play carrying over stands.
      if (phase === 'running')
        carry.carried = [...carrying].map(([player, kept]) => ({
          ...kept,
          time: player.handle.time,
          playing: player.handle.playing,
          told: player.told(),
        }))
      phase = 'over'
      for (const off of unhear) off()
      unhear = []
      // Given back first: the game goes on without what they held, the players stopped or not —
      // the game's camera at once, before each player gives its cut back.
      views.release()
      blender.dispose()
      for (const hold of Object.values(holds)) hold.release()
      for (const player of players) player.dispose()
      // Let go: a script's `game` kept past the run holds none of them.
      players.clear()
      skippable.clear()
      launched.clear()
      carrying.clear()
      runs.clear()
      found = () => null
      named = null
      waiting.clear()
      begun.clear()
    },
  }
}
