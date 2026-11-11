import { describe, expect, it } from 'vitest'
import { createActor, emptyLevel } from './factory'
import type { Actor, Component } from './level'
import {
  PAWN_FORMAT,
  PAWN_VERSION,
  PawnFile,
  pawnRootOf,
  spawnedPawnOf,
  splitStart,
  withPawnAt,
} from './pawn'

describe('a pawn', () => {
  const start = { ...createActor('playerStart'), id: 'start', name: 'Player_Module' }
  const capsule = { ...createActor('group'), id: 'capsule', name: 'Capsule', parentId: 'start' }
  const camera = { ...createActor('camera'), id: 'camera', parentId: 'capsule' }

  it('is split off the start that held it: the start a mark, its scripts the pawn root’s', () => {
    if (start.kind !== 'playerStart') throw new Error('a start')
    const script: Component = { id: 'c', type: 'script', enabled: true, props: {} }
    const scripted = { ...start, components: [script] }
    const { mark, pawn } = splitStart(scripted, [capsule, camera], 'Player')
    expect(mark).toMatchObject({ id: 'start', name: 'PlayerStart', components: [] })
    const root = pawnRootOf(pawn.actors)
    expect(root).toMatchObject({ kind: 'group', name: 'Player_Module', parentId: null })
    expect(root?.components).toHaveLength(1)
    expect(pawn.actors.find(actor => actor.id === 'capsule')?.parentId).toBe(root?.id)
  })

  it('is spawned under the start it begins at, its ids its own there', () => {
    if (start.kind !== 'playerStart') throw new Error('a start')
    const { mark, pawn } = splitStart(start, [capsule, camera], 'Player')
    const actors: Actor[] = [mark]
    const level = { ...emptyLevel('Main'), actors }
    const played = withPawnAt(level, pawn, 'start')
    const root = spawnedPawnOf(played, 'start')
    expect(root?.parentId).toBe('start')
    expect(played.actors.find(actor => actor.name === 'Capsule')?.parentId).toBe(root?.id)
    expect(new Set(played.actors.map(actor => actor.id)).size).toBe(played.actors.length)
  })
})

describe('a pawn file written before the engine had its arm’s lag switch', () => {
  // Its arm lagged at any speed over 0: read now, its lag is turned on, as it played.
  it('keeps its arm lagging', () => {
    const root = { ...createActor('group'), id: 'root' }
    const arm = {
      ...createActor('springArm'),
      id: 'arm',
      parentId: 'root',
      character: { armLagSpeed: 12.5 },
      inheritPitch: false,
    }
    const pawn = PawnFile.parse({
      format: PAWN_FORMAT,
      version: 2,
      name: 'Hero',
      actors: [root, arm],
    })
    expect(pawn.version).toBe(PAWN_VERSION)
    expect(pawn.actors[1]).toHaveProperty('character', {
      armLagSpeed: 12.5,
      armLag: true,
      armInheritPitch: false,
    })
  })
})
