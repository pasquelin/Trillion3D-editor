import { describe, expect, it } from 'vitest'
import { MAIN, templateById } from '@/templates/templates'
import { at, createActor, emptyLevel, meshActor } from './factory'
import type { Actor, ActorOf, Level, LevelSettings, PhysicsType } from './level'
import { startOverNothing } from './playerGround'

function start(name: string, position: [number, number, number], label?: string): Actor {
  const made = createActor('playerStart', { name })
  const placed: Actor = { ...made, transform: at(position) }
  return placed.kind === 'playerStart' && label ? { ...placed, label } : placed
}

/** The basic template's set: a 20 m plane lying flat at zero, its Physics left at None. */
const floor = (physics: PhysicsType) => ({
  ...meshActor('plane', 'Floor', at([0, 0, 0], { rotation: [-90, 0, 0] })),
  size: { width: 20, height: 20 },
  physics,
})

const levelOf = (...actors: Actor[]): Level => ({ ...emptyLevel('Main'), actors })

describe('startOverNothing', () => {
  it('names the Player Start the game uses when the floor under it has no body', () => {
    const level = levelOf(
      floor('none'),
      start('PS-A', [0, 0, 4.5]),
      start('PS-B', [0.9, 0, 2], 'B'),
    )
    expect(startOverNothing(level)?.name).toBe('PS-A')
    const tagged: LevelSettings['player'] = { ...level.settings.player, start: 'B' }
    const found: ActorOf<'playerStart'> | null = startOverNothing({
      ...level,
      settings: { ...level.settings, player: tagged },
    })
    expect(found?.name).toBe('PS-B')
  })

  it('is quiet once the floor is static, and again past its edge or under Kill Z', () => {
    expect(startOverNothing(levelOf(floor('static'), start('PS', [0, 0, 4.5])))).toBeNull()
    expect(startOverNothing(levelOf(floor('static'), start('PS', [12, 0, 0])))?.name).toBe('PS')
    const sunk = { ...floor('static'), transform: at([0, -40, 0], { rotation: [-90, 0, 0] }) }
    expect(startOverNothing(levelOf(sunk, start('PS', [0, 0, 0])))?.name).toBe('PS')
  })

  it('finds the walkable set of the character templates, the look under the start left out', () => {
    for (const id of ['firstPerson', 'thirdPerson', 'topDown']) {
      const level = templateById(id)?.levels()[MAIN]
      expect(level && startOverNothing(level), id).toBeNull()
    }
    const level = templateById('thirdPerson')?.levels()[MAIN]
    const none: PhysicsType = 'none'
    const bare = level && {
      ...level,
      actors: level.actors.map(actor =>
        actor.kind === 'mesh' ? { ...actor, physics: none } : actor,
      ),
    }
    expect(bare && startOverNothing(bare)?.kind).toBe('playerStart')
  })

  it('says nothing for a level with no Player Start, or an avatar driven instead', () => {
    expect(startOverNothing(levelOf(floor('none')))).toBeNull()
    const level = levelOf(floor('none'), meshActor('box', 'Car'), start('PS', [0, 0, 0]))
    const driven: LevelSettings['player'] = {
      ...level.settings.player,
      mode: 'vehicle',
      avatar: 'Car',
    }
    expect(startOverNothing({ ...level, settings: { ...level.settings, player: driven } })).toBe(
      null,
    )
  })

  it('stands on a floor turned and moved by its groups, and never on the look it carries', () => {
    const outer: Actor = { ...createActor('group', { name: 'Outer' }), id: 'outer' }
    const inner: Actor = {
      ...createActor('group', { name: 'Inner' }),
      id: 'inner',
      parentId: 'outer',
      transform: at([10, 0, 0], { rotation: [0, 90, 0] }),
    }
    const ground: Actor = { ...floor('static'), parentId: 'inner' }
    const ps: Actor = { ...start('PS', [10, 0.5, 0]), id: 'ps' }
    // A static plate hung under the start rides with it: never the ground it stands on.
    const look: Actor = { ...floor('static'), id: 'look', parentId: 'ps' }

    expect(startOverNothing(levelOf(outer, inner, ground, ps))).toBeNull()
    expect(startOverNothing(levelOf(outer, inner, ps, look))?.name).toBe('PS')
    expect(
      startOverNothing(levelOf(outer, { ...inner, transform: at([40, 0, 0]) }, ground, ps)),
    ).not.toBeNull()
  })

  it('reads a parent loop once, its actors carried by nothing', () => {
    const a: Actor = { ...floor('static'), id: 'a', parentId: 'b' }
    const b: Actor = { ...createActor('group', { name: 'B' }), id: 'b', parentId: 'a' }

    expect(startOverNothing(levelOf(a, b, start('PS', [0, 0, 0])))).toBeNull()
  })
})
