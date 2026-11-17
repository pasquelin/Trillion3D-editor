import { cachedOn } from '@/engines/core/cachedOn'
import { moduleOn, type ProjectModules } from '@/engine/projectModules'
import type { UiClick } from '@shared/domain/ui'
import { isRecord } from '@shared/guards'
import { isPathLike } from '@/project/storedPaths'
import { isCompiledManifest } from './compiledModel'
import type { GameMode, StartSequence } from './gameMode'
import { actorById } from './hierarchy'
import { animationPlayed } from './animationModule'
import { moduleOfClick, moduleOfGameMode, moduleOfKind, moduleOfSetting } from './kindModules'
import { isMaterialPath } from './materialAsset'
import type { Actor, ActorOf, Level } from './level'
import { capsuleSizeOf, type CapsuleSize } from './avatarParts'
import { worldTransformOf } from './playerGround'
import { sceneBuilt } from './sceneBuilt'
import type { EventThen } from './sequence'
import {
  isListedSequence,
  playedSequenceOf,
  projectSequenceFinder,
  sequenceFinder,
  sequencePathOf,
} from './sequencePlayer'

/**
 * The Map Check: what in the open scene will not work once the game runs, said before Play. Pure,
 * so the Problems panel and the `level.check` action read the same list.
 */

/** What the scene cites outside its actors, and the panel where that path is changed. */
export type ScenePlace = 'settings' | 'world' | 'foliage'

export type MapCheckIssue = { severity: 'error' | 'warning' } & (
  | {
      /** An actor names a project file that is not there: moved outside the editor, or deleted. */
      kind: 'missingFile'
      actorId: string
      actorName: string
      path: string
      /** Where in the actor, dotted: `material.map`, `components.0.props.source`. */
      field: string
    }
  | {
      /** A model actor with no compiled model to draw. */
      kind: 'modelSource'
      actorId: string
      actorName: string
      reason: 'empty' | 'notManifest'
      path: string
    }
  | {
      /** An Ambient Sound, a Particle Effect or a Sequence Player left on nothing to play. */
      kind: 'nothingToPlay'
      actorId: string
      actorName: string
      what: 'sound' | 'effect' | 'sequence'
    }
  | {
      /** A Sequence Player waiting on a trigger it has none of: none chosen, or one gone. */
      kind: 'playerTrigger'
      actorId: string
      actorName: string
      reason: 'none' | 'missing'
    }
  | {
      /** A Sequence Player waiting on an event of the game's bus, naming none. */
      kind: 'playerEvent'
      actorId: string
      actorName: string
    }
  | {
      /** A Sequence Player whose end opens a scene, or plays a sequence, naming none. */
      kind: 'playerEnd'
      actorId: string
      actorName: string
      what: 'scene' | 'sequence'
    }
  | ({
      /**
       * An event the game plays — of a sequence a Sequence Player plays, or one it nests, or one
       * its end or such an event plays next — whose `then` opens a scene or plays a sequence,
       * naming none, or one the project lacks. Said once, by the first player playing the sequence
       * holding it, else by the first player leading to it.
       */
      kind: 'eventThen'
      actorId: string
      actorName: string
    } & EventThenFacts)
  | {
      /** A Sequence Player's binding override naming an actor no longer in the scene. */
      kind: 'playerBinding'
      actorId: string
      actorName: string
      bindingId: string
      /** The id of the actor gone. */
      missingId: string
    }
  | {
      /** Two Player Starts whose capsules cross: one stands where the other does. */
      kind: 'startsOverlap'
      actorId: string
      actorName: string
      otherId: string
      otherName: string
    }
  | {
      /** A constraint holding nothing: its body gone, or one the simulation does not move. */
      kind: 'constraintBody'
      actorId: string
      actorName: string
      body: 'actorA' | 'actorB'
      reason: 'none' | 'missing' | 'noPhysics'
      /** The body's name when it is still in the scene, else the id the constraint names. */
      bodyName: string
    }
  | {
      /** A material file the actor wears cites a file that is not there. */
      kind: 'materialFile'
      actorId: string
      actorName: string
      material: string
      path: string
    }
  | {
      /** The scene's own settings, terrains or foliage name a file that is not there. */
      kind: 'sceneFile'
      place: ScenePlace
      path: string
      field: string
    }
  | {
      /**
       * The game mode's start sequence names what the game does not find — its sequence among the
       * project's (`sequence`), the scene or the sequence its end goes to (`endScene`,
       * `endSequence`) —, or its end names nothing to go to.
       */
      kind: 'startSequence'
      field: 'sequence' | 'endScene' | 'endSequence'
      /** What it names that the game does not find; null where its end names nothing. */
      path: string | null
    }
  | ({
      /**
       * An `eventThen` no Sequence Player of the scene leads to, only the game mode's start
       * sequence: of the sequence it plays, one it nests, or one its end or such an event plays
       * next.
       */
      kind: 'startSequenceThen'
    } & EventThenFacts)
  | ({
      /**
       * A button of an interface the scene shows whose click opens a scene, or plays a sequence
       * whose end opens or plays one (`UiClick`), naming none, or one the project lacks.
       */
      kind: 'guiClick'
      field: 'scene' | 'sequence' | 'endScene' | 'endSequence'
      /** What it names that the game does not find; null where it names nothing. */
      path: string | null
    } & GuiButton)
  | ({
      /**
       * An `eventThen` only a button's click leads to, no Sequence Player nor the start sequence:
       * of the sequence it plays, one it nests, or one its end or such an event plays next.
       */
      kind: 'guiClickThen'
    } & GuiButton &
      EventThenFacts)
)

/** An event the game plays whose `then` names nothing, or what the project lacks. */
type EventThenFacts = {
  /** The sequence holding the event, by its project path. */
  sequence: string
  /** The event's id in that sequence, as `levelSequence.editEvent` takes it. */
  eventId: string
  /** The event's name. */
  event: string
  what: 'scene' | 'sequence'
  /** What it names that the project lacks; null where it names nothing. */
  path: string | null
  /**
   * Whether what leads to it only leads there — by an end, or another event's `then` — rather
   * than plays the sequence holding it itself, or one nesting it.
   */
  led: boolean
}

/** A button of an interface, as Map Check names it: the interface's project path, and itself. */
type GuiButton = { gui: string; elementId: string; elementName: string }

/** A button of an interface the scene shows that does something itself when clicked. */
export type GuiClick = GuiButton & { click: UiClick }

/** What the check needs from the project's disk: every file path, and what each material cites. */
export type MapCheckFacts = {
  files: ReadonlySet<string>
  /** The paths each material file worn by the scene cites, by the material's path. */
  materials: ReadonlyMap<string, readonly string[]>
  /** The capsule of the avatar the scene spawns (`capsuleSizeOf`); the engine's when none is read. */
  capsule?: CapsuleSize
  /**
   * What the events do then as the game plays each sequence the scene may play (`playedSequences`,
   * the buttons' `clicks`, and what they nest and play next), by its path; absent, none read.
   */
  sequences?: ReadonlyMap<string, readonly PlayedThen[]>
  /** What the buttons of the interfaces the scene shows do themselves when clicked; absent, none. */
  clicks?: readonly GuiClick[]
}

/**
 * An event that does something then, as the game plays a sequence — its own, or one of a sequence
 * it nests that fires within its section (`composeSequence`) —: the sequence holding it, by path,
 * and its id and name there.
 */
export type PlayedThen = { sequence: string; eventId: string; event: string; then: EventThen }

/**
 * A string that names a project file: a folder, a slash, a name with an extension, and no scheme
 * — so `bundled:Walk`, a URL, a colour or a clip's own name are never taken for one.
 */
const PROJECT_PATH = /^[^\s:#][^:\n]*\/[^/\n]*\.[A-Za-z0-9]{1,8}$/

/** Whether `text` reads as a path into the project, the leading slash a file may be given aside. */
export function isProjectPath(text: string): boolean {
  return isPathLike(text) && PROJECT_PATH.test(text.replace(/^\/+/, ''))
}

const projectPath = (text: string): string => text.replace(/^\/+/, '')

/** An actor's own words, never a path: its id, its name, its parent and its tags. */
const NOT_PATHS = new Set(['id', 'name', 'parentId', 'tags', 'kind'])

/** No top-level key left out: every field of a document's value may hold a path. */
const EVERY_KEY: ReadonlySet<string> = new Set()

/** Every project path a value holds, with where it sits in it, its top-level `skip` keys aside. */
function citedPaths(value: unknown, skip = EVERY_KEY): [string, string][] {
  const found: [string, string][] = []
  const walk = (node: unknown, at: string): void => {
    if (typeof node === 'string') {
      if (isProjectPath(node)) found.push([at, projectPath(node)])
      return
    }
    if (Array.isArray(node)) return node.forEach((item, index) => walk(item, `${at}.${index}`))
    if (!isRecord(node)) return
    for (const [key, field] of Object.entries(node))
      if (!(at === '' && skip.has(key))) walk(field, at ? `${at}.${key}` : key)
  }
  walk(value, '')
  return found
}

const actorPaths = new WeakMap<Actor, readonly [string, string][]>()

/**
 * `citedPaths` of one actor, kept while the actor is the same object: a gizmo step makes one new
 * actor, so the Problems panel walks that one actor's fields, not every actor's.
 */
const pathsOfActor = (actor: Actor): readonly [string, string][] =>
  cachedOn(actorPaths, actor, () => citedPaths(actor, NOT_PATHS))

/** The paths of a document's value, for the materials a check reads (`mapCheckFacts`). */
export const pathsCitedBy = (value: unknown): string[] => citedPaths(value).map(([, path]) => path)

function modelIssues(actor: ActorOf<'model'>): MapCheckIssue[] {
  const reason = !actor.source.trim()
    ? 'empty'
    : isCompiledManifest(projectPath(actor.source))
      ? null
      : 'notManifest'
  if (!reason) return []
  const { id: actorId, name: actorName, source: path } = actor
  // Left empty is a model just placed and not chosen yet; a wrong source is a fault.
  const severity = reason === 'empty' ? 'warning' : 'error'
  return [{ severity, kind: 'modelSource', actorId, actorName, reason, path }]
}

function playsNothing(actor: Actor): MapCheckIssue[] {
  const what =
    actor.kind === 'ambientSound' && !actor.sound.trim()
      ? 'sound'
      : actor.kind === 'particleEffect' && !actor.system.trim()
        ? 'effect'
        : actor.kind === 'sequencePlayer' && !actor.sequence?.trim()
          ? 'sequence'
          : null
  if (!what) return []
  return [
    { severity: 'warning', kind: 'nothingToPlay', actorId: actor.id, actorName: actor.name, what },
  ]
}

/** Why a constraint's body holds nothing, or null when it holds. */
function bodyFault(
  level: Level,
  body: 'actorA' | 'actorB',
  id: string | undefined,
): { reason: 'none' | 'missing' | 'noPhysics'; bodyName: string } | null {
  // The second body left out is the world, which always holds.
  if (body === 'actorB' && !id) return null
  if (!id) return { reason: 'none', bodyName: '' }
  const held = actorById(level, id)
  if (!held) return { reason: 'missing', bodyName: id }
  if (held.kind !== 'mesh' || held.physics === 'none')
    return { reason: 'noPhysics', bodyName: held.name }
  return null
}

/**
 * Whether a Sequence Player's `field` is left out of the walk for files: its sequences, said by
 * `sequenceFileIssues` and `sequencePlayerIssues`, and the scene its end opens unless its end opens
 * one — never read then.
 */
const notWalked = (actor: ActorOf<'sequencePlayer'>, field: string): boolean =>
  field === 'sequence' ||
  field === 'endSequence' ||
  (actor.atEnd !== 'openScene' && field.startsWith('endScene.'))

/** Whether the game finds a sequence file at `path`: one of the project's that it lists. */
const holdsSequence = (facts: MapCheckFacts, path: string | null): boolean =>
  path !== null && facts.files.has(path) && isListedSequence(path)

/**
 * A Sequence Player's sequence the project no longer holds — wherever it lies: one at the
 * project's root is a file name alone, which the walk of an actor's fields takes for no path —,
 * looked for as the game looks it up (`playedSequenceOf`).
 */
function sequenceFileIssues(actor: Actor, facts: MapCheckFacts): MapCheckIssue[] {
  if (actor.kind !== 'sequencePlayer') return []
  const played = playedSequenceOf(actor)
  if (!played || holdsSequence(facts, played.path)) return []
  const of = { actorId: actor.id, actorName: actor.name }
  const path = played.path ?? played.named
  return [{ severity: 'error', kind: 'missingFile', ...of, path, field: 'sequence' }]
}

const sequenceFiles = new WeakMap<MapCheckFacts, readonly string[]>()
const projectFinders = new WeakMap<MapCheckFacts, (named: string) => string | null>()

/**
 * How the game finds its start sequence among the project's sequences (`projectSequenceFinder`),
 * once per listing.
 */
const inProject = (facts: MapCheckFacts): ((named: string) => string | null) =>
  cachedOn(projectFinders, facts, () => projectSequenceFinder(facts.files))

/**
 * The sequence a name finds in the scene as the game finds it (`sequenceFinder`), by path: one of
 * the project's by path or file name — those the Sequence Players play first, as the game stages
 * them —, else the one a Sequence Player of the scene plays, by its own name, which the project
 * holds — the game plays no other —; null for none.
 */
function sequencesFound(level: Level, facts: MapCheckFacts): (named: string) => string | null {
  const files = cachedOn(sequenceFiles, facts, () => [...facts.files].filter(isListedSequence))
  const players = level.actors.flatMap(actor => {
    const path = actor.kind === 'sequencePlayer' ? (playedSequenceOf(actor)?.path ?? null) : null
    return path && holdsSequence(facts, path) ? [{ name: actor.name, found: path }] : []
  })
  return sequenceFinder(
    [...players.map(one => one.found), ...files].map(path => ({ path, found: path })),
    players,
  )
}

/**
 * What a Sequence Player names in its scene: the trigger it waits on, among the scene's — the event
 * it waits on, given —, what its end goes to, given, the sequence it plays next found as the game
 * finds it (`finds`), and the actors standing in for its sequence's bindings, still there.
 */
function sequencePlayerIssues(
  level: Level,
  actor: ActorOf<'sequencePlayer'>,
  finds: (named: string) => string | null,
): MapCheckIssue[] {
  const of = { actorId: actor.id, actorName: actor.name }
  const next = actor.atEnd === 'playSequence' ? actor.endSequence : undefined
  const unfound: MapCheckIssue[] =
    next?.trim() && !finds(next)
      ? [
          {
            severity: 'error',
            kind: 'missingFile',
            ...of,
            path: sequencePathOf(next) ?? next,
            field: 'endSequence',
          },
        ]
      : []
  const noEvent: MapCheckIssue[] =
    actor.when === 'event' && !actor.event?.trim()
      ? [{ severity: 'warning', kind: 'playerEvent', ...of }]
      : []
  const endsOn =
    actor.atEnd === 'openScene' && !actor.endScene?.scene.trim()
      ? 'scene'
      : actor.atEnd === 'playSequence' && !actor.endSequence?.trim()
        ? 'sequence'
        : null
  const noEnd: MapCheckIssue[] = endsOn
    ? [{ severity: 'warning', kind: 'playerEnd', ...of, what: endsOn }]
    : []
  const gone = Object.entries(actor.bindings ?? {}).flatMap(
    ([bindingId, missingId]): MapCheckIssue[] =>
      // An empty override plays the binding's own actor, as the game does.
      missingId && !actorById(level, missingId)
        ? [{ severity: 'error', kind: 'playerBinding', ...of, bindingId, missingId }]
        : [],
  )
  return [...triggerIssues(level, actor), ...noEvent, ...noEnd, ...unfound, ...gone]
}

/**
 * What a `then` — an event's, an end's, a click's — naming `given` is faulted with: nothing named
 * yet, a warning (one just set so), null for its path; what it names that the game does not find,
 * an error (gone), with that; null where the game finds it. A sequence is looked for as the game
 * finds one (`finds`), a scene by its path — one named alone is the game's to find
 * (`game.loadScene`) —, as a player's end is checked.
 */
function thenFault(
  facts: MapCheckFacts,
  finds: (named: string) => string | null,
  what: 'scene' | 'sequence',
  given: string | undefined,
): { severity: 'error' | 'warning'; path: string | null } | null {
  const named = given?.trim()
  if (!named) return { severity: 'warning', path: null }
  if (what === 'sequence')
    return finds(named) ? null : { severity: 'error', path: sequencePathOf(named) ?? named }
  const path = projectPath(named)
  return isProjectPath(named) && !facts.files.has(path) ? { severity: 'error', path } : null
}

/** The game mode's start sequence as the game plays it: its path, found among the project's. */
type Opening = { path: string; settings: StartSequence }

/**
 * Who leads to an event the game plays, as its issue names it: a Sequence Player of the scene, the
 * game mode's start sequence (`BY_START`), or a button's click.
 */
type Leader =
  | { kind: 'eventThen'; actorId: string; actorName: string }
  | { kind: 'startSequenceThen' }
  | ({ kind: 'guiClickThen' } & GuiButton)

const BY_START: Leader = { kind: 'startSequenceThen' }

const clickedBy = ({ gui, elementId, elementName }: GuiClick): Leader => ({
  kind: 'guiClickThen',
  gui,
  elementId,
  elementName,
})

/** The sequence a click plays, as it names it; none for a click that opens a scene. */
const clickSequence = ({ click }: GuiClick): string | undefined =>
  click.kind === 'playSequence' ? click.sequence : undefined

/** The sequence what a click plays plays next at its end, as it names it. */
const clickEndSequence = ({ click }: GuiClick): string | undefined =>
  click.kind === 'playSequence' && click.atEnd === 'playSequence' ? click.endSequence : undefined

const ledBy = (player: ActorOf<'sequencePlayer'>): Leader => ({
  kind: 'eventThen',
  actorId: player.id,
  actorName: player.name,
})

/**
 * What the events the game plays do then, where they name nothing, a scene the project lacks (a
 * path, as a player's end is checked) or a sequence the game does not find (`finds`): those of the
 * sequences the Sequence Players play, then of the game mode's start sequence (`opening`), begun
 * after them, then of those the buttons' clicks play, then of those their ends and these events
 * play next, each as the game plays it (`PlayedThen`). Each event once, by the first playing the
 * sequence holding it — or one nesting it —, else by the first leading to it (`led`).
 */
function eventThenIssues(
  level: Level,
  facts: MapCheckFacts,
  finds: (named: string) => string | null,
  opening: Opening | null,
): MapCheckIssue[] {
  const played = facts.sequences
  if (!played) return []
  const players = level.actors.filter(
    (actor): actor is ActorOf<'sequencePlayer'> => actor.kind === 'sequencePlayer',
  )
  /**
   * Each sequence the game plays, with who leads to it and whether it only leads there (`led`):
   * the players' own first, then the start sequence, then the buttons' clicks', then what their
   * ends and these events play next, joining the walk as they come.
   */
  const reached = players.flatMap(player => {
    const path = playedSequenceOf(player)?.path
    return path ? [{ path, by: ledBy(player), led: false }] : []
  })
  if (opening) reached.push({ path: opening.path, by: BY_START, led: false })
  const clicks = facts.clicks ?? []
  const next = (named: string | undefined, by: Leader, led = true) => {
    const path = named?.trim() ? finds(named) : null
    if (path) reached.push({ path, by, led })
  }
  for (const click of clicks) next(clickSequence(click), clickedBy(click), false)
  /** The first playing each sequence itself: its events are said by it, wherever nested. */
  const owners = new Map<string, Leader>()
  for (const { path, by } of reached) if (!owners.has(path)) owners.set(path, by)
  for (const player of players)
    if (player.atEnd === 'playSequence') next(player.endSequence, ledBy(player))
  if (opening?.settings.atEnd === 'playSequence') next(opening.settings.endSequence, BY_START)
  for (const click of clicks) next(clickEndSequence(click), clickedBy(click))
  const walked = new Set<string>()
  const said = new Set<string>()
  const issues: MapCheckIssue[] = []
  for (const { path, by: leading, led } of reached) {
    if (walked.has(path)) continue
    walked.add(path)
    for (const { sequence, eventId, event, then } of played.get(path) ?? []) {
      if (then.kind === 'playSequence') next(then.sequence, leading)
      const key = `${sequence}\n${eventId}`
      if (said.has(key)) continue
      said.add(key)
      const what = then.kind === 'openScene' ? 'scene' : 'sequence'
      const named = then.kind === 'openScene' ? then.travel?.scene : then.sequence
      const fault = thenFault(facts, finds, what, named)
      if (!fault) continue
      const owner = owners.get(sequence)
      issues.push({
        ...fault,
        ...(owner ?? leading),
        sequence,
        eventId,
        event,
        what,
        // Played by its owner; else as the walk reached it: played, nested, or led to.
        led: owner ? false : led,
      })
    }
  }
  return issues
}

/** A Sequence Player waiting on a trigger: the trigger actor it names, among the scene's. */
function triggerIssues(level: Level, actor: ActorOf<'sequencePlayer'>): MapCheckIssue[] {
  if (actor.when !== 'trigger') return []
  const reason = !actor.trigger
    ? 'none'
    : actorById(level, actor.trigger)?.kind === 'trigger'
      ? null
      : 'missing'
  if (!reason) return []
  // No trigger chosen yet is a player just set so; one gone is a fault.
  const severity = reason === 'none' ? 'warning' : 'error'
  return [{ severity, kind: 'playerTrigger', actorId: actor.id, actorName: actor.name, reason }]
}

function constraintIssues(level: Level, actor: ActorOf<'constraint'>): MapCheckIssue[] {
  const bodies: ['actorA' | 'actorB', string | undefined][] = [
    ['actorA', actor.actorA],
    ['actorB', actor.actorB],
  ]
  return bodies.flatMap(([body, id]): MapCheckIssue[] => {
    const fault = bodyFault(level, body, id)
    if (!fault) return []
    const of = { actorId: actor.id, actorName: actor.name }
    // No body chosen yet is a constraint just placed; a body gone or still is a fault.
    const severity = fault.reason === 'none' ? 'warning' : 'error'
    return [{ severity, kind: 'constraintBody', body, ...of, ...fault }]
  })
}

/**
 * Starts whose capsules cross: closer than two radii across and one height up or down — the
 * avatar's capsule, as a game mode's sizes are none the game reads.
 */
function overlappingStarts(level: Level, { radius, height }: CapsuleSize): MapCheckIssue[] {
  const starts = level.actors
    .filter((actor): actor is ActorOf<'playerStart'> => actor.kind === 'playerStart')
    .map(start => ({ start, at: worldTransformOf(level, start).position }))
  const issues: MapCheckIssue[] = []
  starts.forEach(({ start, at }, index) => {
    for (const other of starts.slice(index + 1)) {
      const across = Math.hypot(at[0] - other.at[0], at[2] - other.at[2])
      if (across >= 2 * radius || Math.abs(at[1] - other.at[1]) >= height) continue
      issues.push({
        severity: 'warning',
        kind: 'startsOverlap',
        actorId: start.id,
        actorName: start.name,
        otherId: other.start.id,
        otherName: other.start.name,
      })
    }
  })
  return issues
}

function actorFileIssues(actor: Actor, facts: MapCheckFacts): MapCheckIssue[] {
  const issues: MapCheckIssue[] = []
  for (const [field, path] of pathsOfActor(actor)) {
    // A model's source is said once, by `modelIssues`, when it is no model at all.
    if (actor.kind === 'model' && field === 'source' && !isCompiledManifest(path)) continue
    // A Sequence Player's sequences are said once: the one it plays by `sequenceFileIssues`,
    // wherever it lies, the one it plays next by `sequencePlayerIssues`, found as the game finds
    // it; the scene its end opens, only when its end opens one.
    if (actor.kind === 'sequencePlayer' && notWalked(actor, field)) continue
    if (facts.files.has(path)) {
      for (const cited of facts.materials.get(path) ?? [])
        if (!facts.files.has(cited))
          issues.push({
            severity: 'error',
            kind: 'materialFile',
            actorId: actor.id,
            actorName: actor.name,
            material: path,
            path: cited,
          })
      continue
    }
    issues.push({
      severity: 'error',
      kind: 'missingFile',
      actorId: actor.id,
      actorName: actor.name,
      path,
      field,
    })
  }
  return issues
}

/**
 * The files the scene `level` cites outside its actors that are not there — `built` being the
 * scene as the project's worlds build it (`sceneBuilt`): a landscape they do not build (the
 * terrain switched off) — its terrains, the grass grown on their paint — cites files nothing
 * reads; so does placed foliage they do not build (the foliage switched off), its types' models.
 */
function sceneFileIssues(
  level: Level,
  built: Level,
  facts: MapCheckFacts,
  modules: ProjectModules,
): MapCheckIssue[] {
  // A setting of a module switched off (`moduleOfSetting`: the sky hung) is read by nothing.
  const settingsOff = new Set(
    Object.keys(level.settings).filter(field => !moduleOn(modules, moduleOfSetting(field))),
  )
  const places: [ScenePlace, unknown, ReadonlySet<string>][] = [
    ['settings', level.settings, settingsOff],
    ['world', built.world, EVERY_KEY],
    ['foliage', built.foliage, EVERY_KEY],
  ]
  return places.flatMap(([place, value, skipped]) =>
    citedPaths(value, skipped)
      .filter(([, path]) => !facts.files.has(path))
      .map(([field, path]): MapCheckIssue => ({
        severity: 'error',
        kind: 'sceneFile',
        place,
        path,
        field,
      })),
  )
}

/**
 * The game's start sequence `start` (`GameMode.startSequence`), which plays whichever scene the
 * game begins on, checked as a Sequence Player is: its sequence, found among the project's
 * (`opening`; null for none), and what its end goes to, found as the game finds it.
 */
function startSequenceIssues(
  start: StartSequence,
  opening: Opening | null,
  facts: MapCheckFacts,
  finds: (named: string) => string | null,
): MapCheckIssue[] {
  const issues: MapCheckIssue[] = []
  if (!opening) {
    const named = start.sequence.trim()
    const path = sequencePathOf(named) ?? named
    issues.push({ severity: 'error', kind: 'startSequence', field: 'sequence', path })
  }
  const what =
    start.atEnd === 'openScene' ? 'scene' : start.atEnd === 'playSequence' ? 'sequence' : null
  if (!what) return issues
  const next = what === 'scene' ? start.endScene?.scene : start.endSequence
  const fault = thenFault(facts, finds, what, next)
  const field = what === 'scene' ? 'endScene' : 'endSequence'
  if (fault) issues.push({ ...fault, kind: 'startSequence', field })
  return issues
}

/**
 * What the buttons of the interfaces the scene shows do themselves when clicked (`facts.clicks`),
 * checked as a Sequence Player's end is: the scene a click opens, the sequence it plays, found as
 * the game finds it (`finds`), and what that sequence's end opens or plays — one named that the
 * game does not find, an error; one left to choose, a warning.
 */
function guiClickIssues(
  facts: MapCheckFacts,
  finds: (named: string) => string | null,
): MapCheckIssue[] {
  return (facts.clicks ?? []).flatMap(({ click, ...button }) => {
    const said = (
      field: Extract<MapCheckIssue, { kind: 'guiClick' }>['field'],
      given?: string,
    ): MapCheckIssue[] => {
      const what = field === 'scene' || field === 'endScene' ? 'scene' : 'sequence'
      const fault = thenFault(facts, finds, what, given)
      return fault ? [{ ...fault, kind: 'guiClick', ...button, field }] : []
    }
    if (click.kind === 'openScene') return said('scene', click.travel?.scene)
    const end =
      click.atEnd === 'openScene'
        ? said('endScene', click.endScene?.scene)
        : click.atEnd === 'playSequence'
          ? said('endSequence', click.endSequence)
          : []
    return [...said('sequence', click.sequence), ...end]
  })
}

/**
 * Every issue of the scene, and of the game mode `game` it plays in, errors before warnings, each
 * actor's in the scene's order. An actor of a kind of a module the project switched off
 * (`modules`, `moduleOfKind`) — a joint while the physics is, an effect while the particles are —
 * plays no part in the game: no fault of it is said, its fix being rows not shown; nor of a sky
 * hung where it switched the sky off, which nothing reads.
 */
export function mapCheck(
  level: Level,
  facts: MapCheckFacts,
  game?: GameMode,
  modules?: ProjectModules,
): MapCheckIssue[] {
  // The scene as the project's worlds build it (`sceneBuilt`): with the animation off, no clip,
  // graph nor lens a model or a camera names is read, no sequence played, no event of one.
  const built = sceneBuilt(level, modules)
  // Made once a check, when a Sequence Player's end or an event first names a sequence.
  let found: ((named: string) => string | null) | null = null
  const finds = (named: string) => (found ??= sequencesFound(built, facts))(named)
  // One naming no sequence is none, as the game reads it; none of a module switched off.
  const start =
    game?.startSequence?.sequence.trim() && moduleOn(modules, moduleOfGameMode('startSequence'))
      ? game.startSequence
      : undefined
  const path = start ? inProject(facts)(start.sequence) : null
  const opening = start && path ? { path, settings: start } : null
  // The buttons' clicks the game plays: none of a module switched off (`moduleOfClick`: playing a
  // sequence, the animation's), which a played game ignores and the panel no longer offers.
  const clicked: MapCheckFacts = {
    ...facts,
    clicks: facts.clicks?.filter(({ click }) => moduleOn(modules, moduleOfClick(click.kind))),
  }
  const issues = [
    ...built.actors
      .filter(actor => moduleOn(modules, moduleOfKind(actor.kind)))
      .flatMap(actor => [
        ...ownIssues(actor, facts),
        // A constraint is judged by the bodies it names too, elsewhere in the level: never kept;
        // a Sequence Player by the actors and the sequences it names there.
        ...(actor.kind === 'constraint' ? constraintIssues(built, actor) : []),
        ...(actor.kind === 'sequencePlayer' ? sequencePlayerIssues(built, actor, finds) : []),
      ]),
    ...(animationPlayed(modules) ? eventThenIssues(built, clicked, finds, opening) : []),
    ...overlappingStarts(level, facts.capsule ?? capsuleSizeOf(undefined)),
    ...sceneFileIssues(level, built, facts, modules),
    ...(start ? startSequenceIssues(start, opening, facts, finds) : []),
    ...guiClickIssues(clicked, finds),
  ]
  // Stable: an error stays where the scene puts its actor, ahead of every warning.
  return issues.sort(
    (one, other) => Number(one.severity === 'warning') - Number(other.severity === 'warning'),
  )
}

/** The material files the scene's actors may wear, for `mapCheckFacts` to read. */
export function wornMaterials(level: Level): string[] {
  const worn = level.actors.flatMap(actor => pathsOfActor(actor).map(([, path]) => path))
  return [...new Set(worn.filter(isMaterialPath))].sort()
}

/**
 * The sequences the scene's Sequence Players play, by path (`playedSequenceOf`), in the scene's
 * order: as the game stages them, those the project holds claim a file name before its other
 * sequences (`sequenceFinder`).
 */
export const stagedSequences = (level: Level): string[] =>
  level.actors.flatMap(actor =>
    actor.kind === 'sequencePlayer' ? (playedSequenceOf(actor)?.path ?? []) : [],
  )

/**
 * The sequences the buttons' `clicks` play, and play next at their end, as they name them, for
 * `mapCheckFacts` to read the events of.
 */
export const clickedSequences = (clicks: readonly GuiClick[]): string[] =>
  clicks.flatMap(click =>
    [clickSequence(click), clickEndSequence(click)].flatMap(named => named?.trim() || []),
  )

/**
 * The sequences the scene's Sequence Players play, by path (`playedSequenceOf`), and play at their
 * end, as they name them — and the one the game mode's start sequence `start` plays at its end —,
 * for `mapCheckFacts` to read the events of: those, what they nest and what their events play
 * next, never the rest of the game's. The start sequence's own is found among the project's alone.
 */
export function playedSequences(level: Level, start?: StartSequence): string[] {
  const played = level.actors.flatMap(actor => {
    if (actor.kind !== 'sequencePlayer') return []
    const next = actor.atEnd === 'playSequence' ? actor.endSequence?.trim() : undefined
    return [playedSequenceOf(actor)?.path, next].flatMap(named => named || [])
  })
  const after = start?.atEnd === 'playSequence' ? start.endSequence?.trim() : undefined
  return [...new Set(after ? [...played, after] : played)].sort()
}

const issuesHeld = new WeakMap<MapCheckFacts, WeakMap<Actor, readonly MapCheckIssue[]>>()

/**
 * What an actor alone says against the files read, kept while both are the same objects: a gizmo
 * step judges the one actor it moved.
 */
function ownIssues(actor: Actor, facts: MapCheckFacts): readonly MapCheckIssue[] {
  const byActor = cachedOn(issuesHeld, facts, () => new WeakMap<Actor, readonly MapCheckIssue[]>())
  return cachedOn(byActor, actor, () => [
    ...actorFileIssues(actor, facts),
    ...sequenceFileIssues(actor, facts),
    ...(actor.kind === 'model' ? modelIssues(actor) : []),
    ...playsNothing(actor),
  ])
}
