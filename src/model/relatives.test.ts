import { describe, expect, it } from 'vitest'
import { createActor, emptyLevel, meshActor } from './factory'
import type { Actor, Level } from './level'
import { childrenOfAll, sameKindAs } from './relatives'

const at = (actor: Actor, id: string, parentId: string | null = null): Actor => ({
  ...actor,
  id,
  parentId,
})

const tree: Level = {
  ...emptyLevel('Main'),
  actors: [
    at(createActor('group'), 'g'),
    at(meshActor('box', 'b1'), 'b1', 'g'),
    at(createActor('group'), 'inner', 'g'),
    at(meshActor('box', 'b2'), 'b2', 'inner'),
    at(meshActor('sphere', 's'), 's'),
    at(createActor('light', { light: 'point' }), 'p'),
    at(createActor('light', { light: 'spot' }), 'spot'),
  ],
}

describe('selecting by relation', () => {
  it('takes the immediate children only, the parent left out', () => {
    expect(childrenOfAll(tree, ['g'], false)).toEqual(['b1', 'inner'])
  })

  it('takes every descendant when recursive', () => {
    expect(childrenOfAll(tree, ['g'], true)).toEqual(['b1', 'inner', 'b2'])
  })

  it('matches a mesh by its shape and a light by its type', () => {
    expect(sameKindAs(tree, ['b1'])).toEqual(['b1', 'b2'])
    expect(sameKindAs(tree, ['p'])).toEqual(['p'])
  })
})
