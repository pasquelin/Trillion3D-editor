import { actorsById, subtreeIds } from './hierarchy'
import { ActorBase, type ActorKind, type Level, type PlayerMode } from './level'

/**
 * The engine module an actor kind, an actor's field, a scene's setting or a player mode is of
 * (`projectModules.ts`), for one whose only effect is that module's: placed, edited, offered and
 * written only while the project leaves it on — Place Actors, Details, the Game Mode panel,
 * `level.addActor`, `level.updateActor`, `level.updateSettings`, Map Check. One of no module is
 * never hidden; what a scene already holds stays there, kept, whatever the project says.
 */
const KIND_MODULES: Partial<Record<ActorKind, string>> = {
  // A joint holds bodies the simulation moves: nothing else reads it.
  constraint: 'physics',
  // The size of the body the physics walks the player as (`capsuleHeight`, `capsuleRadius`).
  bodyCapsule: 'physics',
  // A Particle Effect plays a particle system where it stands: the particles' alone.
  particleEffect: 'particles',
}

/** An actor's fields only the simulation reads: a body, its mass, its flight model, its ragdoll. */
const FIELD_MODULES: Readonly<Record<string, string>> = {
  physics: 'physics',
  mass: 'physics',
  aircraft: 'physics',
  ragdoll: 'physics',
  physicsAsset: 'physics',
}

/**
 * A scene's settings only a module reads: the gravity the physics pulls with; the sky's parts,
 * what hangs behind them and the parts set aside while it does. The colour behind the scene is the
 * scene's own, drawn without the sky.
 */
const SETTING_MODULES: Readonly<Record<string, string>> = {
  gravity: 'physics',
  sky: 'sky',
  skybox: 'sky',
  skyAside: 'sky',
}

/**
 * What every actor holds (`ActorBase`): its name, its place, whether it shows, its tags — written
 * on an actor of a module switched off as on any other, the Outliner renaming or hiding it.
 */
const SHARED_FIELDS: ReadonlySet<string> = new Set(Object.keys(ActorBase.shape))

/** The module actor kind `kind` is of; undefined for a kind of none. */
export const moduleOfKind = (kind: ActorKind): string | undefined => KIND_MODULES[kind]

const moduleOfField = (field: string): string | undefined => FIELD_MODULES[field]

/** The module a scene's setting `field` is of (`SETTING_MODULES`); undefined for one of none. */
export const moduleOfSetting = (field: string): string | undefined => SETTING_MODULES[field]

/** The modules a new actor is of: its kind's, and those of the fields its `patch` writes. */
export const modulesOfNew = ({
  kind,
  patch,
}: {
  kind: ActorKind
  patch?: Readonly<Record<string, unknown>>
}): (string | undefined)[] => [moduleOfKind(kind), ...Object.keys(patch ?? {}).map(moduleOfField)]

/**
 * The modules an edit writing `patch` on actors of `kinds` is of: each field's, and — for a field
 * past what every actor holds — each kind's: a joint's bodies, a capsule's size.
 */
export function modulesOfEdit(
  kinds: readonly ActorKind[],
  patch: Readonly<Record<string, unknown>>,
): (string | undefined)[] {
  const fields = Object.keys(patch)
  const own = fields.some(field => !SHARED_FIELDS.has(field))
  return [...fields.map(moduleOfField), ...(own ? kinds.map(moduleOfKind) : [])]
}

/**
 * The modules of what duplicating `ids` in `level` makes: the kind of each actor chosen and of
 * everything under it (`moduleOfKind`) — `level.duplicate` and the viewport's Alt+drag alike. The
 * fields of a copy are not read: it holds what the scene already holds.
 */
export function modulesOfDuplicate(level: Level, ids: readonly string[]): (string | undefined)[] {
  const byId = actorsById(level)
  return ids
    .flatMap(id => subtreeIds(level, id))
    .flatMap(id => byId.get(id)?.kind ?? [])
    .map(moduleOfKind)
}

/** A vehicle's or an aeroplane's mode drives a body the physics moves; on foot, none. */
export const moduleOfPlayerMode = (mode: PlayerMode | null | undefined): string | undefined =>
  mode === 'vehicle' || mode === 'aircraft' ? 'physics' : undefined
