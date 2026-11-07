import type { Actor } from '@/model/level'
import { useLevelStore } from '@/stores/level'

/**
 * What the scene holds that some engine settings need, read off the level document alone: the
 * rest (hair, volumes, water, light profiles, captures, surface caches) comes from compiled
 * models or the running game, which the document does not hold.
 */
export type SceneContent = {
  /** A light wears a light function (`lighting/lightFunction/frame.ts`: `lightFunctionCount > 0`). */
  lightFunction: boolean
  /** A light names a draw distance (`scene/light/drawRange.ts`: `named > 0`). */
  lightDrawDistance: boolean
  /** An object is marked first-person (`shadows/firstPerson/selfShadow.ts`: `firstPersonBounds`). */
  firstPersonObject: boolean
  /** An object stands for a first-person body (`vsmFarShadow.ts`: `mobility.worldSpace > 0`). */
  firstPersonBody: boolean
}

export type SceneContentFact = keyof SceneContent

export const NO_CONTENT: SceneContent = {
  lightFunction: false,
  lightDrawDistance: false,
  firstPersonObject: false,
  firstPersonBody: false,
}

/** The engine fields a light or an object overrides by name. */
const overrides = (actor: Actor, member: 'light' | 'object'): Record<string, unknown> =>
  actor.engine?.[member] ?? {}

/** One pass over the actors, no allocation but the answer: it runs at every change of the level. */
export function sceneContentOf(actors: readonly Actor[] | undefined): SceneContent {
  let lightFunction = false
  let lightDrawDistance = false
  let firstPersonObject = false
  let firstPersonBody = false
  for (const actor of actors ?? []) {
    if (actor.kind === 'light') {
      const own = overrides(actor, 'light')
      if (actor.lightFunction || own.lightFunction) lightFunction = true
      if (typeof own.maxDrawDistance === 'number' && own.maxDrawDistance > 0)
        lightDrawDistance = true
    }
    const body = overrides(actor, actor.kind === 'light' ? 'light' : 'object')
    if (body.firstPerson === true) firstPersonObject = true
    if (body.firstPersonWorldSpaceRepresentation === true) firstPersonBody = true
  }
  return { lightFunction, lightDrawDistance, firstPersonObject, firstPersonBody }
}

/** Whether a light can light the air (`atmosphereSun.ts`): the lamps `lampsOfTheAir` reads. */
const isDirectionalLight = (actor: Actor) => actor.kind === 'light' && actor.light === 'directional'

export type GateScene = { content: SceneContent; lamps: Actor[] }

const NO_SCENE: GateScene = { content: NO_CONTENT, lamps: [] }

const sameContent = (a: SceneContent, b: SceneContent) =>
  a.lightFunction === b.lightFunction &&
  a.lightDrawDistance === b.lightDrawDistance &&
  a.firstPersonObject === b.firstPersonObject &&
  a.firstPersonBody === b.firstPersonBody

const sameLamps = (a: readonly Actor[], b: readonly Actor[]) =>
  a.length === b.length && a.every((lamp, index) => lamp === b[index])

const passes = new WeakMap<readonly Actor[], GateScene>()
let lastPass: GateScene = NO_SCENE

/**
 * What the gates read of the actors, kept to what can change an answer, in ONE pass per version of
 * the actors: the selector runs at every store notification (a selection, a hover, each step of a
 * drag), and walking the actors again for each of them was the cost. Moving a crate gives the
 * previous answer back, the same object, so the table is not worked out again for it. `lamps` are
 * the actors themselves, which an edit replaces only where it lands.
 */
export function gateSceneOf(actors: readonly Actor[] | undefined): GateScene {
  if (!actors) return NO_SCENE
  const known = passes.get(actors)
  if (known) return known
  const content = sceneContentOf(actors)
  const lamps = actors.filter(isDirectionalLight)
  const same = sameContent(content, lastPass.content) && sameLamps(lamps, lastPass.lamps)
  const pass = same ? lastPass : { content, lamps }
  passes.set(actors, pass)
  lastPass = pass
  return pass
}

/** What the gates read of the actors (`gateSceneOf`). */
export const useGateScene = (): GateScene =>
  useLevelStore(state => gateSceneOf(state.level?.actors))
