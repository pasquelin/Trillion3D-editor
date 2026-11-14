import { createContext, useContext } from 'react'
import { act } from '@/core/actions/registry'
import { AXES, CHANNELS } from '@/model/axisLocks'
import type { Actor } from '@/model/level'
import type { EngineTarget } from '@/model/engineFields'
import type { FieldValue, PropertyField } from '@shared/domain/propertySpec'
import { isPlainRecord } from '@shared/guards'

/**
 * Multi-selection editing: what the Details panel's sections write to and read their
 * « Multiple Values » from. The selected actors of the anchor's kind, the anchor last; every
 * selected actor when the kinds differ, and the panel then draws only what all of them have.
 */
export type DetailsTargets = {
  ids: readonly string[]
  actors: readonly Actor[]
  /** Whether every selected actor is of the anchor's kind, so its kind's sections apply to all. */
  sameKind: boolean
  /**
   * Where a patch goes for an actor a Level Sequence carries itself (a spawnable): its template, by
   * `levelSequence.updateSpawn` — no scene holds it. Its Details then draws the rows a patch
   * writes alone: none of the engine's own fields, its partition or what reads the scene.
   */
  spawn?: (patch: Record<string, unknown>) => void
}

export const DetailsTargetsContext = createContext<DetailsTargets | null>(null)

/** The targets for a section drawn for `actor`: the panel's, or the actor alone outside it. */
export function useDetailsTargets(actor: Actor): DetailsTargets {
  const held = useContext(DetailsTargetsContext)
  return held?.ids.includes(actor.id) ? held : { ids: [actor.id], actors: [actor], sameKind: true }
}

/**
 * `level.updateActor` on every target at once: one undo step for the whole edit — a sequence's own
 * actor's template instead (`spawn`).
 */
export function usePatch(actor: Actor): (patch: Record<string, unknown>) => void {
  const { ids, spawn } = useDetailsTargets(actor)
  if (spawn) return spawn
  return patch =>
    act('level.updateActor', ids.length > 1 ? { ids, patch } : { id: actor.id, patch }, 'ui')
}

/** Whether `actor` is one a Level Sequence carries itself, edited through its template (`spawn`). */
export const useSpawned = (actor: Actor): boolean => useDetailsTargets(actor).spawn !== undefined

/** The other targets, typed as the anchor: the panel only gathers actors of the anchor's kind. */
export function useKindPeers<A extends Actor>(actor: A): A[] {
  const { actors } = useDetailsTargets(actor)
  return actors.filter((one): one is A => one.kind === actor.kind && one.id !== actor.id)
}

/** The anchor's fields as every target has them — `commonFields` over the panel's targets. */
export function useCommonFields<A extends Actor>(
  actor: A,
  fieldsOf: (one: A) => PropertyField[],
): PropertyField[] {
  return sharedFields(actor, useKindPeers(actor), fieldsOf)
}

/**
 * `useCommonFields` once the peers are in hand, for a section that builds its fields only when it
 * is drawn: a scrub over some 280 meshes builds every peer's fields at each step.
 */
export function sharedFields<A extends Actor>(
  actor: A,
  peers: readonly A[],
  fieldsOf: (one: A) => PropertyField[],
): PropertyField[] {
  const own = fieldsOf(actor)
  return peers.length ? commonFields(own, peers.map(fieldsOf)) : own
}

export function sameFieldValue(one: unknown, other: unknown): boolean {
  if (one === other) return true
  return JSON.stringify(one) === JSON.stringify(other)
}

/** Whether another target reads otherwise than the anchor through `read`: « Multiple Values ». */
export function useDiffer<A extends Actor>(actor: A): (read: (one: A) => unknown) => boolean {
  const peers = useKindPeers(actor)
  return read => peers.some(peer => !sameFieldValue(read(peer), read(actor)))
}

/**
 * The rule for several objects in one Details view: a field shows only where every one of
 * them has it, and reads « Multiple Values » where they disagree.
 */
export function commonFields(
  own: readonly PropertyField[],
  others: readonly (readonly PropertyField[])[],
): PropertyField[] {
  return own.flatMap((field, at) => {
    const values: FieldValue[] = []
    let unsetApart = false
    for (const list of others) {
      // Actors of one kind list their fields in one order: the same place first, then a search.
      const placed = list[at]
      const peer = placed?.name === field.name ? placed : list.find(one => one.name === field.name)
      if (!peer) return []
      values.push(peer.value)
      if (peer.unset !== field.unset) unsetApart = true
    }
    const mixed = unsetApart || values.some(value => !sameFieldValue(value, field.value))
    // The anchor holds nothing but another does: the field is no longer empty, its reset stays.
    return [mixed ? { ...field, mixed, ...(unsetApart ? { unset: false } : {}) } : field]
  })
}

/** The keys on which `records` disagree — engine fields read off several actors. */
export function mixedKeys(records: readonly Record<string, unknown>[]): ReadonlySet<string> {
  const [first, ...rest] = records
  if (!first || rest.length === 0) return NO_KEYS
  const mixed = new Set<string>()
  const keys = new Set(records.flatMap(record => Object.keys(record)))
  for (const key of keys)
    if (rest.some(record => !sameFieldValue(record[key], first[key]))) mixed.add(key)
  // One empty answer for all: a memoised form handed a new set would redraw whole.
  return mixed.size ? mixed : NO_KEYS
}

const NO_KEYS: ReadonlySet<string> = new Set()

/**
 * Where several actors' transforms disagree, as `position.x` names — one string, so a panel
 * subscribed to it redraws only when the answer changes, not at every step of a drag.
 */
export function mixedTransformAxes(actors: readonly Pick<Actor, 'transform'>[]): string {
  const [first, ...rest] = actors
  if (!first) return ''
  return CHANNELS.flatMap(channel =>
    AXES.flatMap((axis, at) =>
      rest.some(one => one.transform[channel][at] !== first.transform[channel][at])
        ? [`${channel}.${axis}`]
        : [],
    ),
  ).join(' ')
}

/**
 * What moved from `before` to `after`, as the patch `engine.setActorFields` lays down: where both
 * are objects, the keys that changed at any depth (`null` for one let go, which takes it away);
 * anything else is `after` whole. How a form that hands back its whole value says which keys it
 * touched.
 */
export function changesOf(before: unknown, after: unknown): unknown {
  if (!isPlainRecord(after) || !(before === undefined || isPlainRecord(before))) return after
  const was = before ?? {}
  const changed: Record<string, unknown> = {}
  for (const key of new Set([...Object.keys(was), ...Object.keys(after)]))
    if (!sameFieldValue(was[key], after[key]))
      changed[key] = after[key] === undefined ? null : changesOf(was[key], after[key])
  return changed
}

/**
 * The two writes of an engine row over every target, one undo step each, told apart by the row
 * and carried out by the action — `engine.setActorFields`' two modes, which an agent has too: a
 * value it sets, which every actor ends up holding, and the keys it edits inside a value, which
 * leave each actor's other keys as they were.
 */
export type EngineWrite = {
  /** Each field written as it is on every target: a Paste, a preset, a value given whole. */
  set: (values: Record<string, unknown>) => void
  /** The keys `patch` names, laid into each target's own fields; `null` takes one away. */
  edit: (patch: Record<string, unknown>) => void
}

export function useEngineWrite(actor: Actor, target: EngineTarget): EngineWrite {
  const { ids } = useDetailsTargets(actor)
  const who = ids.length > 1 ? { ids } : { id: actor.id }
  return {
    set: values => act('engine.setActorFields', { ...who, target, values }, 'ui'),
    edit: patch => act('engine.setActorFields', { ...who, target, patch }, 'ui'),
  }
}
