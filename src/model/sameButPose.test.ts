import { describe, expect, it } from 'vitest'
import { meshActor } from './factory'
import type { Actor } from './level'
import { sameButPose } from './sameButPose'

describe('sameButPose', () => {
  const crate = meshActor('box', 'Crate')
  const moved: Actor = { ...crate, transform: { ...crate.transform, position: [1, 2, 3] } }

  it('holds an actor moved, turned or scaled for the same', () => {
    expect(sameButPose(crate, moved)).toBe(true)
  })

  it('tells a renamed actor apart, unless its name is set aside too', () => {
    const renamed = { ...moved, name: 'Box' }
    expect(sameButPose(crate, renamed)).toBe(false)
    expect(sameButPose(crate, renamed, ['name'])).toBe(true)
  })

  it('tells apart any other change, and a missing actor', () => {
    expect(sameButPose(crate, { ...crate, tags: ['loot'] })).toBe(false)
    expect(sameButPose(crate, undefined)).toBe(false)
  })

  it('tells apart a field added or taken away, even one set aside', () => {
    const nameless: Record<string, unknown> = { ...crate }
    delete nameless.name
    expect(sameButPose(crate, { ...crate, extra: 1 } as Actor)).toBe(false) // `as`: one key more
    expect(sameButPose(crate, nameless as Actor, ['name'])).toBe(false) // `as`: one key fewer
  })
})
