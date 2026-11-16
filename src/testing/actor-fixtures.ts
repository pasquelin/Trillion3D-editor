import { createActor } from '@/model/factory'
import type { Actor, ActorOf } from '@/model/level'

/** An actor of `kind` as the editor makes one, `patch` over it. */
export function ofKind<K extends Actor['kind']>(
  kind: K,
  patch: Partial<ActorOf<K>> = {},
): ActorOf<K> {
  const made = createActor(kind)
  // `as`: `createActor` answers the union, and `kind` picked the member it made.
  return { ...(made as ActorOf<K>), ...patch }
}
