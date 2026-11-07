import { beforeEach, describe, expect, it } from 'vitest'
import { addActors } from '@/model/edits'
import { emptyLevel, meshActor } from '@/model/factory'
import type { Level } from '@/model/level'
import {
  editLevel,
  isLevelDirty,
  openLevel,
  rebaseLevel,
  revertLevel,
  undoLevel,
  useLevelStore,
} from '@/stores/level'
import { projectFs, useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { readJson } from '@/vfs/types'
import { saveLevel, saveLevelAs } from './levelFiles'

/** A scene saved while the person goes on working: the autosave runs under a gizmo's drag. */

const SCENE = 'Scenes/Main.scene.json'

/** The writes held back until `land()`; `writing` answers once one has started. */
function heldWrites() {
  const fs = projectFs()
  let land = () => {}
  let started = () => {}
  const landed = new Promise<void>(resolve => (land = resolve))
  const writing = new Promise<void>(resolve => (started = resolve))
  useProjectStore.setState({
    fs: {
      ...fs,
      write: async (path, data) => {
        started()
        await landed
        return fs.write(path, data)
      },
    },
  })
  return { land, writing }
}

const level = (): Level => {
  const open = useLevelStore.getState().level
  if (!open) throw new Error('no scene is open')
  return open
}
const isDirty = () => isLevelDirty(useLevelStore.getState())
const actorNames = () => level().actors.map(actor => actor.name)
const added = (name: string) => (held: Level) => addActors(held, [meshActor('box', name)])
const fileOf = async (path: string) => {
  const read: unknown = await readJson(projectFs(), path)
  return read as Level // `as`: what the save under test has just written.
}

beforeEach(() => {
  useProjectStore.setState({ fs: memoryFileSystem() })
  openLevel(SCENE, emptyLevel('Main'))
})

describe('a save', () => {
  it('marks what it wrote saved', async () => {
    editLevel('first', added('First'))
    expect(isDirty()).toBe(true)

    await saveLevel()

    expect(isDirty()).toBe(false)
    expect((await fileOf(SCENE)).actors.map(actor => actor.name)).toEqual(['First'])
  })

  it('leaves an edit made during the write unsaved, and « Don’t save » goes back to the file', async () => {
    editLevel('first', added('First'))
    const { land, writing } = heldWrites()
    const save = saveLevel()
    await writing
    editLevel('late', added('Late'))
    land()
    await save

    expect((await fileOf(SCENE)).actors.map(actor => actor.name)).toEqual(['First'])
    expect(actorNames()).toEqual(['First', 'Late'])
    expect(isDirty()).toBe(true)

    revertLevel()
    expect(actorNames()).toEqual(['First'])
    expect(isDirty()).toBe(false)
  })

  it('stands on the step it wrote: undoing the edit made during the write is clean again', async () => {
    editLevel('first', added('First'))
    const { land, writing } = heldWrites()
    const save = saveLevel()
    await writing
    editLevel('late', added('Late'))
    land()
    await save

    undoLevel()
    expect(actorNames()).toEqual(['First'])
    expect(isDirty()).toBe(false)
  })

  it('keeps what came in from outside during the write through « Don’t save »', async () => {
    editLevel('first', added('First'))
    const { land, writing } = heldWrites()
    const save = saveLevel()
    await writing
    rebaseLevel('linked', held => ({ ...held, name: 'Rebased' }))
    editLevel('late', added('Late'))
    land()
    await save

    revertLevel()
    expect(level().name).toBe('Rebased')
    expect(actorNames()).toEqual(['First'])
  })

  it('does not call a scene saved that opened during the write', async () => {
    editLevel('first', added('First'))
    const { land, writing } = heldWrites()
    const save = saveLevel()
    await writing
    openLevel('Scenes/Other.scene.json', emptyLevel('Other'))
    land()
    await save

    expect(isDirty()).toBe(false)
    expect(level().name).toBe('Other')
    editLevel('edit', added('Edit'))
    revertLevel()
    expect(actorNames()).toEqual([])
  })

  it('marks nothing when the write fails', async () => {
    editLevel('first', added('First'))
    const fs = projectFs()
    useProjectStore.setState({
      fs: {
        ...fs,
        write: () => Promise.reject(new Error('disk full')),
      },
    })

    await expect(saveLevel()).rejects.toThrow('disk full')
    expect(isDirty()).toBe(true)
  })
})

describe('a save under another name', () => {
  it('opens the copy, saved', async () => {
    editLevel('first', added('First'))

    const path = await saveLevelAs('Copy')

    expect(useLevelStore.getState().path).toBe(path)
    expect(level().name).toBe('Copy')
    expect(isDirty()).toBe(false)
    expect(undoLevel()).toBe(false)
  })

  it('keeps an edit made during the write, unsaved, one undo from what the copy’s file holds', async () => {
    editLevel('first', added('First'))
    const { land, writing } = heldWrites()
    const save = saveLevelAs('Copy')
    await writing
    editLevel('late', added('Late'))
    land()
    const path = await save

    expect(useLevelStore.getState().path).toBe(path)
    expect(level().name).toBe('Copy')
    expect(actorNames()).toEqual(['First', 'Late'])
    expect((await fileOf(path)).actors.map(actor => actor.name)).toEqual(['First'])
    expect(isDirty()).toBe(true)

    expect(undoLevel()).toBe(true)
    expect(actorNames()).toEqual(['First'])
    expect(level().name).toBe('Copy')
    expect(isDirty()).toBe(false)
  })

  it('leaves a scene opened during the write open', async () => {
    const { land, writing } = heldWrites()
    const save = saveLevelAs('Copy')
    await writing
    openLevel('Scenes/Other.scene.json', emptyLevel('Other'))
    land()
    const path = await save

    expect(useLevelStore.getState().path).toBe('Scenes/Other.scene.json')
    expect((await fileOf(path)).name).toBe('Copy')
  })
})
