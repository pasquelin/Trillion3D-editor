import { describe, expect, it } from 'vitest'
import schema from '../../public/engine/schema.json'
import { createActor, emptyLevel, IDENTITY } from './factory'
import type { Actor } from './level'
import {
  capsuleSizeOf,
  hungTransform,
  isPartField,
  socketOf,
  unhungMoves,
  unhungTransform,
} from './pawnParts'

const arm: Actor = {
  ...createActor('group'),
  kind: 'springArm',
  id: 'arm',
  character: { armLength: 4, armOffset: [0.5, 0.2, -1] },
}
const camera: Actor = { ...createActor('camera'), id: 'cam', parentId: 'arm', transform: IDENTITY }

describe('a pawn’s parts', () => {
  it('hang what a spring arm holds at its socket: its length back, moved by its offset', () => {
    expect(socketOf(arm)).toEqual([0.5, 0.2, 3])
    expect(socketOf(createActor('group'))).toBeNull()
    expect(hungTransform(arm, IDENTITY).position).toEqual([0.5, 0.2, 3])
    expect(hungTransform(createActor('group'), IDENTITY)).toBe(IDENTITY)
  })

  it('give a place dragged in the arm’s frame back as the child’s own, round trip', () => {
    const dragged = hungTransform(arm, { ...IDENTITY, position: [1, 2, 3] })
    expect(unhungTransform(arm, dragged).position).toEqual([1, 2, 3])
    const level = { ...emptyLevel('Pawn'), actors: [arm, camera] }
    const moves = unhungMoves(level, new Map([['cam', hungTransform(arm, IDENTITY)]]))
    expect(moves.get('cam')?.position).toEqual([0, 0, 0])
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
