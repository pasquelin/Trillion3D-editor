import { describe, expect, it } from 'vitest'
import { clipOf, pastedActors } from './clipboard'
import { createActor, emptyLevel, IDENTITY, meshActor } from './factory'
import type { Actor, Level } from './level'
import { worldTransformOf } from './playerGround'

const box = (id: string, parentId: string | null = null, x = 0): Actor => ({
  ...meshActor('box', id),
  id,
  parentId,
  transform: { position: [x, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
})

const group = (id: string, x: number): Actor => ({
  ...createActor('group'),
  id,
  transform: { position: [x, 0, 0], rotation: [0, 0, 0], scale: [2, 2, 2] },
})

const level = (actors: Actor[]): Level => ({ ...emptyLevel('Main'), actors })

describe('the actor clipboard', () => {
  it('carries a copied child into the world, so it lands where it stood', () => {
    const held = level([group('g', 10), box('child', 'g', 1)])

    const clip = clipOf(held, ['child'])

    expect(worldTransformOf(held, box('child', 'g', 1)).position).toEqual([12, 0, 0])
    expect(clip.actors[0]?.parentId).toBeNull()
    expect(clip.actors[0]?.transform.position).toEqual([12, 0, 0])
  })

  it('takes a copied parent whole, its children once, in their own frame', () => {
    const clip = clipOf(level([group('g', 10), box('child', 'g', 1)]), ['g', 'child'])

    expect(clip.roots).toEqual(['g'])
    expect(clip.actors.map(actor => actor.id)).toEqual(['g', 'child'])
    expect(clip.actors[1]?.transform.position).toEqual([1, 0, 0])
  })

  it('pastes fresh ids each time, the children following their new parent', () => {
    const clip = clipOf(level([group('g', 0), box('child', 'g')]), ['g'])

    const first = pastedActors(clip)
    const second = pastedActors(clip)

    expect(first.roots[0]).not.toBe(second.roots[0])
    expect(first.actors[1]?.parentId).toBe(first.roots[0])
    expect(first.actors.map(actor => actor.id)).not.toContain('g')
  })

  it('hands a pasted joint the pasted bodies, and keeps a body left behind', () => {
    const made = createActor('constraint')
    if (made.kind !== 'constraint') throw new Error('a constraint was asked for')
    const joint: Actor = { ...made, id: 'j', actorA: 'a', actorB: 'outside' }
    const clip = clipOf(level([box('a'), joint]), ['a', 'j'])

    const { actors } = pastedActors(clip)
    const pastedJoint = actors.find(actor => actor.kind === 'constraint')

    expect(pastedJoint?.kind === 'constraint' && pastedJoint.actorA).toBe(actors[0]?.id)
    expect(pastedJoint?.kind === 'constraint' && pastedJoint.actorB).toBe('outside')
  })

  it('carries a child of an arm camera out from its socket, where it hangs', () => {
    const arm: Actor = {
      ...box('arm'),
      kind: 'armCamera',
      transform: { position: [0, 1.5, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
      character: { armLength: 4, armOffset: [0.5, 0, 0] },
    }
    const camera: Actor = {
      ...createActor('camera'),
      id: 'cam',
      parentId: 'arm',
      transform: IDENTITY,
    }
    const clip = clipOf(level([arm, camera]), ['cam'])
    expect(clip.actors[0]?.transform.position).toEqual([0.5, 1.5, 4])
  })
})
