import { cachedOn } from '@/engines/core/cachedOn'
import { isRecord } from '@shared/guards'
import { isPathLike } from '@/project/storedPaths'
import { isCompiledManifest } from './compiledModel'
import { actorById } from './hierarchy'
import { isMaterialPath } from './materialAsset'
import { characterNumber, type Actor, type ActorOf, type Level } from './level'
import { worldTransformOf } from './playerGround'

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
      /** An Ambient Sound or a Particle Effect left on nothing to play. */
      kind: 'nothingToPlay'
      actorId: string
      actorName: string
      what: 'sound' | 'effect'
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
)

/** What the check needs from the project's disk: every file path, and what each material cites. */
export type MapCheckFacts = {
  files: ReadonlySet<string>
  /** The paths each material file worn by the scene cites, by the material's path. */
  materials: ReadonlyMap<string, readonly string[]>
}

/** The capsule the engine gives a character when the scene sets none (`characterSettings.ts`). */
const CAPSULE = { radius: 0.34, height: 1.76 }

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

/** Starts whose capsules cross: closer than two radii across and one height up or down. */
function overlappingStarts(level: Level): MapCheckIssue[] {
  const { character } = level.settings.player
  const radius = characterNumber(character, 'capsuleRadius') ?? CAPSULE.radius
  const height = characterNumber(character, 'capsuleHeight') ?? CAPSULE.height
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

function sceneFileIssues(level: Level, facts: MapCheckFacts): MapCheckIssue[] {
  const places: [ScenePlace, unknown][] = [
    ['settings', level.settings],
    ['world', level.world],
    ['foliage', level.foliage],
  ]
  return places.flatMap(([place, value]) =>
    citedPaths(value)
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

/** Every issue of the scene, errors before warnings, each actor's in the scene's order. */
export function mapCheck(level: Level, facts: MapCheckFacts): MapCheckIssue[] {
  const issues = [
    ...level.actors.flatMap(actor => [
      ...ownIssues(actor, facts),
      // A constraint is judged by the bodies it names too, elsewhere in the level: never kept.
      ...(actor.kind === 'constraint' ? constraintIssues(level, actor) : []),
    ]),
    ...overlappingStarts(level),
    ...sceneFileIssues(level, facts),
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

const issuesHeld = new WeakMap<MapCheckFacts, WeakMap<Actor, readonly MapCheckIssue[]>>()

/**
 * What an actor alone says against the files read, kept while both are the same objects: a gizmo
 * step judges the one actor it moved.
 */
function ownIssues(actor: Actor, facts: MapCheckFacts): readonly MapCheckIssue[] {
  const byActor = cachedOn(issuesHeld, facts, () => new WeakMap<Actor, readonly MapCheckIssue[]>())
  return cachedOn(byActor, actor, () => [
    ...actorFileIssues(actor, facts),
    ...(actor.kind === 'model' ? modelIssues(actor) : []),
    ...playsNothing(actor),
  ])
}
