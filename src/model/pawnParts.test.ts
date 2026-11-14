import { describe, expect, it } from 'vitest'
import schema from '../../public/engine/schema.json'
import { createActor } from './factory'
import type { Actor } from './level'
import { capsuleSizeOf, isPartField, socketOf } from './pawnParts'

const arm: Actor = {
  ...createActor('group'),
  kind: 'springArm',
  id: 'arm',
  character: { armLength: 4, armOffset: [0.5, 0.2, -1] },
}

describe('a pawn’s parts', () => {
  it('hang what a spring arm holds at its socket: its length back, moved by its offset', () => {
    expect(socketOf(arm)).toEqual([0.5, 0.2, 3])
    expect(socketOf(createActor('group'))).toBeNull()
  })

  it('hold the arm’s and the body’s fields, a game mode the rest', () => {
    expect(['armLagSpeed', 'armLength', 'capsuleHeight', 'capsuleRadius'].every(isPartField)).toBe(
      true,
    )
    expect(isPartField('walkSpeed')).toBe(false)
  })

  it('size a capsule that sets nothing as the engine does', () => {
    const { character } = schema.objects
    expect(capsuleSizeOf(createActor('bodyCapsule'))).toEqual({
      height: character.capsuleHeight?.default,
      radius: character.capsuleRadius?.default,
    })
  })
})
