import { isRecord } from '@shared/guards'
import type { Actor, ActorKind } from './level'

/**
 * Find in Level: the actors a search names — by name, tag and kind as before, and by what they
 * hold: a field at a dotted path (`material.color`, `components.*.props.source`), a value
 * anywhere, a word in any of their texts. Pure, for `level.find` and whatever list asks next.
 */
type ActorQuery = {
  /** A part of the name, any case. */
  name?: string
  tag?: string
  kind?: ActorKind
  /** A dotted path into the actor; `*` stands for any key or index at its place. */
  property?: string
  /** Equal to a number or a boolean; a string is a part of the text, any case. */
  value?: string | number | boolean
  /** A part of any text the actor holds — its name, its tags, a path, a script's — any case. */
  text?: string
}

type ActorValue = string | number | boolean

/** What sits at `path` in `node`, every match of a `*` included. */
function valuesAt(node: unknown, path: readonly string[]): unknown[] {
  const [head, ...rest] = path
  if (head === undefined) return [node]
  const children = Array.isArray(node)
    ? head === '*'
      ? node
      : [node[Number(head)]]
    : isRecord(node)
      ? head === '*'
        ? Object.values(node)
        : [node[head]]
      : []
  return children.filter(child => child !== undefined).flatMap(child => valuesAt(child, rest))
}

/** Every plain value under `node`: what a value searched with no path is compared with. */
function leavesOf(node: unknown): ActorValue[] {
  if (typeof node === 'string' || typeof node === 'number' || typeof node === 'boolean')
    return [node]
  if (Array.isArray(node)) return node.flatMap(leavesOf)
  return isRecord(node) ? Object.values(node).flatMap(leavesOf) : []
}

const folded = (text: string): string => text.toLocaleLowerCase()

/** A value matches a wanted one: a number or a boolean by equality, a text by a part of it. */
function matches(held: unknown, wanted: ActorValue): boolean {
  if (typeof wanted === 'string')
    return typeof held === 'string' && folded(held).includes(folded(wanted))
  return held === wanted
}

/** Whether `actor` answers every part of `query` it is given. */
export function actorMatches(actor: Actor, query: ActorQuery): boolean {
  const { name, tag, kind, property, value, text } = query
  if (name && !folded(actor.name).includes(folded(name))) return false
  if (tag && !actor.tags.includes(tag)) return false
  if (kind && actor.kind !== kind) return false
  const held = property ? valuesAt(actor, property.split('.')) : leavesOf(actor)
  if (property && held.length === 0) return false
  if (value !== undefined && !held.some(one => matches(one, value))) return false
  if (text && !leavesOf(actor).some(one => matches(one, text))) return false
  return true
}

/** What the actor holds at `property`: one value, or all of them where a `*` found several. */
export function actorProperty(actor: Actor, property: string): unknown {
  const held = valuesAt(actor, property.split('.'))
  return property.includes('*') ? held : held[0]
}
