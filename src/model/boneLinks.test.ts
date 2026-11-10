import { describe, expect, it } from 'vitest'
import { createActor, emptyLevel } from './factory'
import { boneLinksOf } from './hierarchy'
import type { Actor } from './level'

const bone = (id: string, parentId: string | null): Actor => ({
  ...createActor('bone', { name: id }),
  id,
  parentId,
})

describe('the stretches of a skeleton', () => {
  it('runs a bone towards each child bone, and alone at a leaf; a part is none', () => {
    const level = {
      ...emptyLevel('Hero'),
      actors: [
        bone('hips', null),
        bone('spine', 'hips'),
        bone('leg', 'hips'),
        { ...createActor('mesh'), id: 'body', parentId: 'hips' },
      ],
    }

    const links = boneLinksOf(level).map(({ bone, child }) => [bone.id, child?.id ?? null])

    expect(links).toEqual([
      ['hips', 'spine'],
      ['hips', 'leg'],
      ['spine', null],
      ['leg', null],
    ])
  })
})
