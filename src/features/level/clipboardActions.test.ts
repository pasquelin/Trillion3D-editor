import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { registerActions, runAction } from '@/core/actions/registry'
import { emptyLevel, meshActor } from '@/model/factory'
import type { Actor } from '@/model/level'
import { openLevel, selectActors, useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { LEVEL_ACTIONS } from './actions'
import { CLIPBOARD_ACTIONS, useActorClipboard } from './clipboardActions'
import { RELATIVES_ACTIONS } from './relativesActions'

const box = (id: string, parentId: string | null = null): Actor => ({
  ...meshActor('box', id),
  id,
  name: id,
  parentId,
})
const actors = () => useLevelStore.getState().level?.actors ?? []

beforeAll(() => registerActions([...LEVEL_ACTIONS, ...CLIPBOARD_ACTIONS, ...RELATIVES_ACTIONS]))

beforeEach(() => {
  useProjectStore.setState({ fs: memoryFileSystem() })
  useActorClipboard.setState({ clip: null })
  openLevel('Scenes/Main.scene.json', { ...emptyLevel('Main'), actors: [box('a'), box('b')] })
})

describe('copying actors from one level to another', () => {
  it('pastes into the level opened after the copy, and selects what it pasted', async () => {
    selectActors(['a'])
    await runAction('level.copy')
    openLevel('Scenes/Other.scene.json', emptyLevel('Other'))

    const pasted = await runAction('level.paste')

    expect(actors().map(actor => actor.name)).toEqual(['a'])
    expect(pasted.ok && useLevelStore.getState().selection).toEqual([actors()[0]?.id])
  })

  it('cuts in one undo step, which brings the actors back', async () => {
    await runAction('level.cut', { ids: ['b'] })
    expect(actors().map(actor => actor.id)).toEqual(['a'])

    await runAction('level.undo')
    expect(actors().map(actor => actor.id)).toEqual(['a', 'b'])
  })

  it('refuses to paste while nothing was copied', async () => {
    expect((await runAction('level.paste')).ok).toBe(false)
  })
})

describe('attaching to the last chosen actor', () => {
  it('hangs the others under the last of the selection', async () => {
    selectActors(['b', 'a'])
    await runAction('level.attach')

    expect(actors().find(actor => actor.id === 'b')?.parentId).toBe('a')
  })

  it('refuses to hang a parent under its own child', async () => {
    openLevel('Scenes/Tree.scene.json', {
      ...emptyLevel('Tree'),
      actors: [box('top'), box('child', 'top')],
    })

    expect((await runAction('level.attach', { ids: ['top'], parentId: 'child' })).ok).toBe(false)
  })
})

describe('locking an actor’s movement', () => {
  it('holds every axis, so a move leaves the actor where it stood, and lets it go again', async () => {
    await runAction('level.lockMovement', { ids: ['a'] })
    await runAction('level.setTransform', { id: 'a', position: [5, 5, 5] })
    expect(actors().find(actor => actor.id === 'a')?.transform.position).toEqual([0, 0.5, 0])

    await runAction('level.lockMovement', { ids: ['a'] })
    await runAction('level.setTransform', { id: 'a', position: [5, 5, 5] })
    expect(actors().find(actor => actor.id === 'a')?.transform.position).toEqual([5, 5, 5])
  })
})
