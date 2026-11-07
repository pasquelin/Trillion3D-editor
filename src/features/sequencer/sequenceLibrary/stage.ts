import { actorsById } from '@/model/hierarchy'
import type { Actor, ActorOf, Level, LightType, Vec3 } from '@/model/level'
import { halfExtentsOf } from '@/model/playerGround'

/**
 * What a preset finds in the scene it is made for: who it films, moves and lights. Only reads; what
 * is missing the sequence brings itself (`draft.ts`).
 */

export type PresetScene = {
  level: Level | null
  /** The actors selected in the editor; one alone is what a preset takes as its subject. */
  selection: readonly string[]
}

/** Half-metres past which a mesh is the ground or a wall a shot stands in, not what it films. */
const SCENERY_EXTENT = 15

export const camerasOf = (level: Level | null): ActorOf<'camera'>[] =>
  (level?.actors ?? [])
    .filter((actor): actor is ActorOf<'camera'> => actor.kind === 'camera')
    .sort((one, other) => Number(other.main) - Number(one.main))

/** Half its extent on each of its axes, in metres; what has no shape counts as a person or a thing. */
export function halfSizeOf(actor: Actor): Vec3 {
  const [sx, sy, sz] = actor.transform.scale
  const held = (half: Vec3): Vec3 => [
    half[0] * Math.abs(sx),
    half[1] * Math.abs(sy),
    half[2] * Math.abs(sz),
  ]
  if (actor.kind === 'mesh') return held(halfExtentsOf(actor))
  if (actor.kind === 'model' || actor.kind === 'playerStart') return held([0.5, 0.9, 0.5])
  return held([0.5, 0.5, 0.5])
}

const isMesh = (actor: Actor): actor is ActorOf<'mesh'> => actor.kind === 'mesh'

/** Something a shot is about: a model, or a mesh that is neither flat ground nor scenery. */
function isProp(actor: Actor): boolean {
  if (actor.kind === 'model') return true
  if (!isMesh(actor) || actor.shape === 'plane') return false
  return Math.max(...halfSizeOf(actor)) < SCENERY_EXTENT
}

function selected({ level, selection }: PresetScene): Actor | null {
  const only = selection.length === 1 ? selection[0] : undefined
  return (only && level && actorsById(level).get(only)) || null
}

/** The actor selected alone, else the first prop, else where a player or a group stands. */
export function castSubject(scene: PresetScene): Actor | null {
  const chosen = selected(scene)
  if (chosen && chosen.kind !== 'camera') return chosen
  const actors = scene.level?.actors ?? []
  return (
    actors.find(isProp) ??
    actors.find(actor => actor.kind === 'playerStart') ??
    actors.find(actor => actor.kind === 'group') ??
    null
  )
}

/** The same, for what only a mesh can do (its material's colour). Never the floor. */
export function castMesh(scene: PresetScene): ActorOf<'mesh'> | null {
  const chosen = selected(scene)
  if (chosen && isMesh(chosen)) return chosen
  return (scene.level?.actors ?? []).filter(isMesh).find(isProp) ?? null
}

/** Those who share a shot with the subject: the scene's other props, in order. */
export const castPartners = ({ level }: PresetScene, subject: Actor): Actor[] =>
  (level?.actors ?? []).filter(actor => actor.id !== subject.id && isProp(actor))

const isLight = (actor: Actor): actor is ActorOf<'light'> => actor.kind === 'light'

export const LAMPS: readonly LightType[] = ['point', 'spot', 'rectArea']

/**
 * The light selected, else the first of the scene: of the types a cue needs when it names some (a
 * sun, a spot), else preferably a lamp, whose changes read better than a whole sky's.
 */
export function castLight(
  scene: PresetScene,
  types?: readonly LightType[],
): ActorOf<'light'> | null {
  const fits = (light: ActorOf<'light'>) => !types || types.includes(light.light)
  const chosen = selected(scene)
  if (chosen && isLight(chosen) && fits(chosen)) return chosen
  const lights = (scene.level?.actors ?? []).filter(isLight).filter(fits)
  return lights.find(light => LAMPS.includes(light.light)) ?? lights[0] ?? null
}
