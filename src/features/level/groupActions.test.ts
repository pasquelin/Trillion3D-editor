import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { registerActions, runAction } from '@/core/actions/registry'
import { emptyLevel, meshActor } from '@/model/factory'
import type { Actor } from '@/model/level'
import { openLevel, selectActors, useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { LEVEL_ACTIONS } from './actions'

const box = (id: string): Actor => ({ ...meshActor('box', id), id })
const actors = () => useLevelStore.getState().level?.actors ?? []
const named = (name: string) => actors().find(actor => actor.name === name)

beforeAll(() => registerActions(LEVEL_ACTIONS))

beforeEach(() => {
  useProjectStore.setState({ fs: memoryFileSystem() })
  openLevel('Scenes/Main.scene.json', {
    ...emptyLevel('Main'),
    actors: [box('a'), box('b'), box('c')],
  })
})

describe('level.group and level.ungroup', () => {
  it('groups the selection, selects the group, and one undo takes it all back', async () => {
    selectActors(['a', 'b'])
    const result = await runAction('level.group')

    const group = named('Group')
    expect(result.ok && group).toBeTruthy()
    expect(useLevelStore.getState().selection).toEqual([group?.id])
    expect(
      actors()
        .filter(actor => actor.parentId === group?.id)
        .map(actor => actor.id),
    ).toEqual(['a', 'b'])

    await runAction('level.undo')
    expect(named('Group')).toBeUndefined()
    expect(actors().every(actor => actor.parentId === null)).toBe(true)
  })

  it('ungroups back to the parent and selects the freed actors', async () => {
    await runAction('level.group', { ids: ['b', 'c'] })
    const result = await runAction('level.ungroup')

    expect(result).toEqual({ ok: true, data: { ids: ['b', 'c'] } })
    expect(named('Group')).toBeUndefined()
    expect(useLevelStore.getState().selection).toEqual(['b', 'c'])
  })

  it('refuses to group nothing, and to ungroup what is not a group', async () => {
    expect((await runAction('level.group')).ok).toBe(false)
    selectActors(['a'])
    expect(await runAction('level.ungroup')).toMatchObject({ ok: false, error: /ungroup/ })
  })
})

describe('level.reorder', () => {
  it('moves actors between two others in one step', async () => {
    await runAction('level.reorder', { ids: ['c'], parentId: null, index: 0 })
    expect(actors().map(actor => actor.id)).toEqual(['c', 'a', 'b'])
    await runAction('level.undo')
    expect(actors().map(actor => actor.id)).toEqual(['a', 'b', 'c'])
  })

  it('refuses an index that is not a place', async () => {
    const result = await runAction('level.reorder', { ids: ['a'], parentId: null, index: -1 })
    expect(result.ok).toBe(false)
  })
})
