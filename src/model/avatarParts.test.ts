import { describe, expect, it } from 'vitest'
import schema from '../../public/engine/schema.json'
import { createActor } from './factory'
import type { Actor } from './level'
import { capsuleSizeOf, isPartField, socketOf } from './avatarParts'

const arm: Actor = {
  ...createActor('group'),
  kind: 'armCamera',
  id: 'arm',
  character: { armLength: 4, armOffset: [0.5, 0.2, -1] },
}

describe('an avatar’s parts', () => {
  it('hang what an arm camera holds at its socket: its length back, moved by its offset', () => {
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
