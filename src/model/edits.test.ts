import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import {
  duplicateActors,
  groupActors,
  patchActor,
  patchActors,
  patchedActor,
  reorderActors,
  reparent,
  ungroupActors,
} from './edits'
import { createActor, emptyLevel, meshActor } from './factory'
import { actorById, actorsById } from './hierarchy'
import { Actor, LightActor, type Level } from './level'

describe('patchedActor', () => {
  it('keeps the material defaults a partial material leaves out', () => {
    const crate = meshActor('box', 'Crate')
    const red = patchedActor(crate, { material: { color: '#ff0000' } })
    expect(red.kind === 'mesh' && red.material).toEqual({ ...crate.material, color: '#ff0000' })
  })

  it('merges one engine class without dropping another', () => {
    const crate = patchedActor(meshActor('box', 'Crate'), {
      engine: { object: { castShadow: false } },
    })
    const next = patchedActor(crate, { engine: { physics: { friction: 0.2 } } })
    expect(next.engine).toEqual({ object: { castShadow: false }, physics: { friction: 0.2 } })
  })

  it('takes a light’s IES file or source image off with null, over MCP', () => {
    const spot = patchedActor(createActor('light', { light: 'spot' }), { iesProfile: 'A.ies' })
    expect(spot.kind === 'light' && spot.iesProfile).toBe('A.ies')
    const bare = patchedActor(spot, { iesProfile: null })
    expect(bare.kind === 'light' && bare.iesProfile).toBeUndefined()
  })

  it('says in its input schema that the two light files are text or null', () => {
    const { properties } = z.toJSONSchema(LightActor, { io: 'input', unrepresentable: 'any' })
    for (const name of ['iesProfile', 'sourceTexture'])
      expect(properties?.[name]).toMatchObject({ type: ['string', 'null'] })
  })

  it('never keeps a null file: an added actor and an update both clear it', () => {
    const added = patchedActor(createActor('light', { light: 'rectArea' }), {
      sourceTexture: null,
      iesProfile: null,
    })
    // Absent, not null and not undefined.
    expect('sourceTexture' in added).toBe(false)
    expect('iesProfile' in added).toBe(false)
  })

  it('drops a key that holds undefined, in every actor an Actor parse hands back', () => {
    const spot = createActor('light', { light: 'spot' })
    const parsed = Actor.parse({ ...spot, iesProfile: null })
    expect('iesProfile' in parsed).toBe(false)
  })

  it('refuses an IES profile that is not an .ies file, and says so', () => {
    const spot = createActor('light', { light: 'spot' })
    expect(() => patchedActor(spot, { iesProfile: 'Audio/Steps.ogg' })).toThrow(/\.ies/)
    expect(patchedActor(spot, { iesProfile: 'Lights/Down.IES' })).toMatchObject({
      iesProfile: 'Lights/Down.IES',
    })
  })

  // « Own actor » on a multi-selection sends the same null to every player: one that never held an
  // override refused it, and with it the whole update.
  it('takes nothing off a record the actor does not hold yet, rather than refuse the null', () => {
    const bare = createActor('sequencePlayer', { name: 'Bare' })
    const cast = { ...createActor('sequencePlayer', { name: 'Cast' }), bindings: { b1: 'x' } }
    const level = { ...emptyLevel('Main'), actors: [bare, cast] }
    const patch = { bindings: { b1: null } }
    const next = patchActors(level, [
      [bare.id, patch],
      [cast.id, patch],
    ])
    expect(actorById(next, bare.id)).toMatchObject({ bindings: {} })
    expect(actorById(next, cast.id)).toMatchObject({ bindings: {} })
  })

  it('refuses a change that leaves an invalid actor, naming the field', () => {
    expect(() => patchedActor(meshActor('box', 'Crate'), { physics: 'flying' })).toThrow(/physics/)
  })

  it('refuses engine fields of a class its kind holds none of, and takes away what one left', () => {
    const camera = createActor('camera')
    const given = { engine: { object: { renderMarkedDepth: true } } }
    expect(() => patchedActor(camera, given)).toThrow(/takes no engine fields, not object/)
    const left: Actor = { ...camera, engine: given.engine }
    const cleared = patchedActor(left, { engine: { object: { renderMarkedDepth: null } } })
    expect(cleared.engine?.object?.renderMarkedDepth).toBeUndefined()
  })

  // Details keeps its sections on the actor's identity: a rename must not look like a new material.
  it('shares the objects a change leaves as they were', () => {
    const crate = meshActor('box', 'Crate')
    const renamed = patchedActor(crate, { name: 'Box' })
    expect(renamed.kind === 'mesh' && renamed.material).toBe(crate.material)
    expect(renamed.transform).toBe(crate.transform)
    expect(renamed.tags).toBe(crate.tags)
    expect(patchedActor(crate, { material: { color: '#ff0000' } }).tags).toBe(crate.tags)
  })
})

const actorOf = (id: string, parentId: string | null = null): Actor => ({
  ...meshActor('box', id),
  id,
  parentId,
})
const levelOf = (actors: Actor[]): Level => ({ ...emptyLevel('Test'), actors })
const order = (level: Level, parentId: string | null = null) =>
  level.actors.filter(actor => actor.parentId === parentId).map(actor => actor.id)

describe('a material a model shares', () => {
  const wearing = (id: string, share: string): Actor => ({
    ...meshActor('box', id),
    id,
    materialShare: share,
  })
  const level = levelOf([wearing('a', '1'), wearing('b', '1'), wearing('c', '2')])
  const color = (edited: Level, id: string) => {
    const actor = actorById(edited, id)
    return actor?.kind === 'mesh' ? actor.material.color : null
  }

  it('changes on every object wearing it, whichever is edited', () => {
    const next = patchActor(level, 'b', { material: { color: '#ff0000' } })
    expect(['a', 'b', 'c'].map(id => color(next, id))).toEqual(['#ff0000', '#ff0000', '#b8c4d6'])
  })

  it('leaves the others alone when what changes is not the material', () => {
    const next = patchActors(level, [['a', { name: 'Door' }]])
    expect(actorById(next, 'b')).toBe(actorById(level, 'b'))
  })
})

describe('patchActors', () => {
  const level = levelOf(['a', 'b', 'c', 'd'].map(id => actorOf(id)))
  const chosen = ['c', 'a', 'c']
  const patches = chosen.map((id, at): [string, Record<string, unknown>] => [
    id,
    { material: at === 2 ? { metalness: 1 } : { roughness: 0.25 } },
  ])

  it('gives the level patchActor gives, one actor after the other, an id named twice included', () => {
    const oneByOne = patches.reduce((edited, [id, patch]) => patchActor(edited, id, patch), level)
    expect(patchActors(level, patches)).toEqual(oneByOne)
  })

  it('keeps every actor it does not name as it was', () => {
    const next = patchActors(level, patches)
    expect(actorById(next, 'b')).toBe(actorById(level, 'b'))
    expect(actorById(next, 'd')).toBe(actorById(level, 'd'))
  })

  it('refuses an id the level does not hold', () => {
    expect(() =>
      patchActors(level, [
        ['a', {}],
        ['zz', {}],
      ]),
    ).toThrow('No actor with id zz')
  })
})

describe('reorderActors', () => {
  it('lands a batch together at the index counted once it has left', () => {
    const level = levelOf(['a', 'b', 'c', 'd', 'e'].map(id => actorOf(id)))
    // Without b and d the root reads a c e; index 3 is its end.
    expect(order(reorderActors(level, ['b', 'd'], null, 3))).toEqual(['a', 'c', 'e', 'b', 'd'])
    expect(order(reorderActors(level, ['d', 'b'], null, 0))).toEqual(['d', 'b', 'a', 'c', 'e'])
  })

  it('moves a whole subtree into another parent, the parent still first', () => {
    const level = levelOf([actorOf('g'), actorOf('x'), actorOf('y', 'x'), actorOf('h')])
    const next = reorderActors(level, ['x'], 'g', 0)
    expect(order(next, 'g')).toEqual(['x'])
    expect(order(next, 'x')).toEqual(['y'])
    expect(next.actors.findIndex(a => a.id === 'x')).toBeLessThan(
      next.actors.findIndex(a => a.id === 'y'),
    )
  })

  it('refuses a move under the moved actor itself', () => {
    const level = levelOf([actorOf('x'), actorOf('y', 'x')])
    expect(() => reorderActors(level, ['x'], 'y', 0)).toThrow(/under itself/)
  })
})

describe('reparent', () => {
  it('appends to the new parent’s children and leaves that parent where it stands', () => {
    const level = levelOf([actorOf('a'), actorOf('b'), actorOf('g'), actorOf('c', 'g')])
    const next = reparent(level, ['a'], 'g')
    expect(order(next)).toEqual(['b', 'g'])
    expect(order(next, 'g')).toEqual(['c', 'a'])
  })
})

describe('groupActors', () => {
  it('sets the group at the place of the first member, so the list does not jump', () => {
    const level = levelOf([actorOf('x'), actorOf('a'), actorOf('y'), actorOf('b')])
    const next = groupActors(level, ['b', 'a'], { ...createActor('group'), id: 'g' })
    expect(order(next)).toEqual(['x', 'g', 'y'])
    expect(order(next, 'g')).toEqual(['a', 'b'])
  })

  const group = (): Actor => ({ ...createActor('group'), id: 'g' })

  it('hangs the topmost of the selection from a group under their shared parent', () => {
    const level = levelOf([actorOf('p'), actorOf('a', 'p'), actorOf('b', 'p'), actorOf('c', 'b')])
    const next = groupActors(level, ['a', 'b', 'c'], group())
    expect(actorById(next, 'g')?.parentId).toBe('p')
    expect(order(next, 'g')).toEqual(['a', 'b'])
    // c came along with b, and was not flattened into the group.
    expect(actorById(next, 'c')?.parentId).toBe('b')
  })

  it('goes to the root when the members have different parents', () => {
    const level = levelOf([actorOf('p'), actorOf('a', 'p'), actorOf('b')])
    expect(actorById(groupActors(level, ['a', 'b'], group()), 'g')?.parentId).toBeNull()
  })
})

describe('ungroupActors', () => {
  it('frees the children at the group’s place and removes the group', () => {
    const inside = [actorOf('a', 'g'), actorOf('b', 'g')]
    const level = levelOf([actorOf('x'), { ...createActor('group'), id: 'g' }, ...inside])
    const { level: next, ids } = ungroupActors(levelOf([...level.actors, actorOf('z')]), ['g'])
    expect(ids).toEqual(['a', 'b'])
    expect(actorById(next, 'g')).toBeUndefined()
    expect(order(next)).toEqual(['x', 'a', 'b', 'z'])
  })

  it('keeps a child where it stands when the group was moved and turned', () => {
    const turned: Actor = {
      ...createActor('group'),
      id: 'g',
      transform: { position: [10, 0, 0], rotation: [0, 90, 0], scale: [2, 2, 2] },
    }
    const child: Actor = {
      ...actorOf('a', 'g'),
      transform: { position: [1, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
    }
    const freed = actorById(ungroupActors(levelOf([turned, child]), ['g']).level, 'a')
    // A quarter turn about Y sends +X to -Z; the group's scale doubles the offset.
    expect(freed?.transform).toEqual({
      position: [10, 0, -2],
      rotation: [0, 90, 0],
      scale: [2, 2, 2],
    })
  })
})

describe('duplicateActors', () => {
  it('puts the copy at the very same place, under the same parent', () => {
    const level = levelOf([actorOf('p'), actorOf('a', 'p')])
    const { level: next, ids } = duplicateActors(level, ['a'])
    const copy = actorById(next, ids[0] ?? '')
    expect(copy?.parentId).toBe('p')
    expect(copy?.transform).toEqual(actorById(level, 'a')?.transform)
  })

  // As a paste does: a joint duplicated with its bodies holds the copies, not the originals.
  it('hands a duplicated joint the duplicated bodies, and keeps a body left behind', () => {
    const made = createActor('constraint')
    if (made.kind !== 'constraint') throw new Error('a constraint was asked for')
    const joint: Actor = { ...made, id: 'j', actorA: 'a', actorB: 'outside' }
    const level = levelOf([actorOf('a'), actorOf('outside'), joint])

    const { level: next, ids } = duplicateActors(level, ['a', 'j'])
    const copy = actorById(next, ids[1] ?? '')

    expect(copy?.kind === 'constraint' && copy.actorA).toBe(ids[0])
    expect(copy?.kind === 'constraint' && copy.actorB).toBe('outside')
  })

  it('binds a duplicated skinned mesh to the duplicated bones, and keeps a bone left behind', () => {
    const mesh = actorOf('m')
    if (mesh.kind !== 'mesh') throw new Error('a mesh was asked for')
    const skinned: Actor = {
      ...mesh,
      skin: { joints: ['hip', 'outside'], inverseBind: Array.from({ length: 32 }, () => 0) },
    }
    const level = levelOf([actorOf('hip'), actorOf('outside'), skinned])

    const { level: next, ids } = duplicateActors(level, ['hip', 'm'])
    const copy = actorById(next, ids[1] ?? '')

    expect(copy?.kind === 'mesh' && copy.skin?.joints).toEqual([ids[0], 'outside'])
    expect(actorById(next, 'm')).toEqual(skinned)
  })

  it('hands a duplicated Sequence Player its duplicated trigger and stand-ins, keeps the others', () => {
    const made = createActor('sequencePlayer')
    if (made.kind !== 'sequencePlayer') throw new Error('a sequence player was asked for')
    const player: Actor = {
      ...made,
      id: 's',
      when: 'trigger',
      trigger: 't',
      bindings: { hero: 'a', door: 'outside' },
    }
    const level = levelOf([actorOf('t'), actorOf('a'), actorOf('outside'), player])

    const { level: next, ids } = duplicateActors(level, ['t', 'a', 's'])
    const copy = actorById(next, ids[2] ?? '')

    expect(copy?.kind === 'sequencePlayer' && copy.trigger).toBe(ids[0])
    expect(copy?.kind === 'sequencePlayer' && copy.bindings).toEqual({
      hero: ids[1],
      door: 'outside',
    })
  })
})

describe('actorsById', () => {
  it('finds what actorById finds, the first of a repeated id, once per actor list', () => {
    const level = levelOf([actorOf('a'), { ...actorOf('b'), name: 'first' }, actorOf('b')])
    expect(actorsById(level).get('b')).toBe(actorById(level, 'b'))
    expect(actorsById({ ...level })).toBe(actorsById(level))
    expect(actorsById(levelOf([...level.actors]))).not.toBe(actorsById(level))
  })
})
