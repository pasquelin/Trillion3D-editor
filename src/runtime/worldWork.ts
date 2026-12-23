import { cachedOn } from '@/engines/core/cachedOn'

/**
 * What a world is still to be given before it shows its level whole: models, pictures, material
 * files, a sky, a terrain, foliage. Each part says its own as it starts it; what draws one image
 * and no other (`referenceShot.ts`) waits for all of it. The engine waits for its pages itself: it
 * knows nothing of what was not handed to it yet.
 */
const works = new WeakMap<object, Set<Promise<unknown>>>()

/** `work` is under way for `world`, until it settles either way; for no world, nothing is noted. */
export function underWay(world: object | undefined, work: Promise<unknown>): void {
  if (!world) return
  const held = cachedOn(works, world, () => new Set<Promise<unknown>>())
  const settled: Promise<unknown> = work.then(
    () => held.delete(settled),
    () => held.delete(settled),
  )
  held.add(settled)
}

/** Notes work with no promise of its own under way for `world`; what is returned ends it. */
export function workFor(world: object | undefined): () => void {
  let end = (): void => {}
  underWay(world, new Promise<void>(resolve => (end = resolve)))
  return end
}

/** Settles once nothing is under way for `world`, what each landing started included. */
export async function worldSettled(world: object): Promise<void> {
  const held = works.get(world)
  while (held?.size) await Promise.all([...held])
}
