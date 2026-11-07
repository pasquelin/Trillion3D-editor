import { describe, expect, it } from 'vitest'
import { drawsNode, hideIn, NOTHING_ISOLATED } from '@/engines/scene/isolation'
import { createActor, emptyLevel, meshActor } from '@/model/factory'
import type { Actor, Level } from '@/model/level'
import { isolationFor, toggledIsolation } from './levelIsolation'

const at = (actor: Actor, id: string, parentId: string | null = null): Actor => ({
  ...actor,
  id,
  parentId,
})

const level: Level = {
  ...emptyLevel('Main'),
  actors: [
    at(createActor('group'), 'g'),
    at(meshActor('box', 'pick'), 'pick', 'g'),
    at(meshActor('box', 'under'), 'under', 'pick'),
    at(meshActor('box', 'other'), 'other'),
  ],
}

describe('isolating actors of the level', () => {
  it('keeps the subtree of what it isolates and the parents it hangs from', () => {
    const held = isolationFor(level, ['pick'])

    expect(['g', 'pick', 'under'].every(id => drawsNode(held, id, true))).toBe(true)
    expect(drawsNode(held, 'other', true)).toBe(false)
  })

  it('leaves an isolation, and a hide by hand, with the same key', () => {
    expect(toggledIsolation(isolationFor(level, ['pick']), level, [])).toBe(NOTHING_ISOLATED)
    expect(toggledIsolation(hideIn(NOTHING_ISOLATED, ['other']), level, [])).toBe(NOTHING_ISOLATED)
  })
})
