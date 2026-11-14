import { beforeEach, describe, expect, it, vi } from 'vitest'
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
import { ProjectChanged, projectFs, useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { openInStore } from '@/testing/project-fixtures'
import { readJson } from '@/vfs/types'
import type { BorrowedViewport, SceneViewport } from '@/engine/viewport'
import { setOwnedView, setViewportStatus } from '@/engine/viewportRegistry'
import { inFileTurn } from './jsonFile'
import { createLevelFile, isSavingLevel, saveLevel, saveLevelAs, writingScene } from './levelFiles'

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
  openInStore(memoryFileSystem())
  openLevel(SCENE, emptyLevel('Main'))
})

describe('a save', () => {
  // A sequence's tab looks at the scene through an eye of its own, and is the view the actions
  // reach while it is in front: the scene keeps the eye of its own tab.
  it('keeps the eye of the scene’s own view, never a sequence’s looking at it', async () => {
    const own = { position: [1, 2, 3], target: [0, 0, 0] }
    // `as`: the members of a view a save reads.
    setOwnedView('level', 'ready', { cameraPose: () => own } as unknown as SceneViewport)
    const sequenceView = {
      cameraPose: () => ({ position: [9, 9, 9], target: [0, 0, 0] }),
      onRenderSize: () => () => undefined,
    }
    // `as`: as above, for the view the actions reach.
    setViewportStatus('ready', sequenceView as unknown as BorrowedViewport)

    await saveLevel()

    setViewportStatus('closed')
    setOwnedView('level', 'closed')
    expect((await fileOf(SCENE)).editorCamera).toEqual(own)
  })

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

  // The save read the scene before its turn: the one opened meanwhile was written over the first.
  it('writes nothing when another scene opened while it waited for the file’s turn', async () => {
    editLevel('first', added('First'))
    let land = () => {}
    const landed = new Promise<void>(resolve => (land = resolve))
    const turn = inFileTurn(SCENE, () => landed)
    const save = saveLevel()
    openLevel('Scenes/Other.scene.json', { ...emptyLevel('Other'), actors: [] })
    editLevel('edit', added('Other edit'))
    land()
    await turn
    await expect(save).rejects.toThrow(SCENE)
    expect(await projectFs().stat(SCENE)).toBeFalsy()
    expect(isDirty()).toBe(true)
  })

  it('tells its own write of a scene however its path is spelt', async () => {
    let land = () => {}
    const landed = new Promise<void>(resolve => (land = resolve))
    const write = writingScene(`/${SCENE}`, () => landed)
    expect(isSavingLevel(SCENE)).toBe(true)
    land()
    await write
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

  it('stays its own while a second save of the file still writes: it is not read back', async () => {
    const fs = projectFs()
    const lands: (() => void)[] = []
    useProjectStore.setState({
      fs: {
        ...fs,
        write: async (path, data) => {
          await new Promise<void>(resolve => lands.push(resolve))
          return fs.write(path, data)
        },
      },
    })
    const first = saveLevel()
    const second = saveLevel()
    await vi.waitFor(() => expect(lands).toHaveLength(1))

    lands[0]?.()
    await first
    // The second waits for the file's turn, the editor's own save all the while.
    expect(isSavingLevel(SCENE)).toBe(true)

    await vi.waitFor(() => expect(lands).toHaveLength(2))
    lands[1]?.()
    await second
    expect(isSavingLevel(SCENE)).toBe(false)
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

describe('a new scene', () => {
  it('takes back nothing it never wrote, called off once its project was left', async () => {
    const left = projectFs()
    const made = createLevelFile('Arena', {}, async () => {
      // Another tab of the project writes a scene of that name; this one then opens another.
      await left.write('Scenes/Arena.scene.json', '{}')
      openInStore(memoryFileSystem(), 'other')
      return false
    })

    await expect(made).rejects.toThrow(ProjectChanged)
    expect(await left.stat('Scenes/Arena.scene.json')).not.toBeNull()
  })

  it('writes over no scene another tab wrote while the question stayed open', async () => {
    const files = projectFs()
    const made = createLevelFile('Arena', {}, async () => {
      // Past the hold other tabs keep, one of them makes a scene of that name.
      await files.write('Scenes/Arena.scene.json', '{ "theirs": true }')
      return true
    })

    await expect(made).rejects.toThrow('already exists')
    expect(await readJson(files, 'Scenes/Arena.scene.json')).toEqual({ theirs: true })
  })

  it('lays nothing more once another project opens while its files are laid', async () => {
    const left = projectFs()
    const opened = memoryFileSystem()
    const write = left.write.bind(left)
    const laid: string[] = []
    vi.spyOn(left, 'write').mockImplementation(async (path, data) => {
      // Role folders' markers and the index aside, what the template lays.
      if (!path.startsWith('.') && !path.includes('/.')) {
        laid.push(path)
        // The first file laid, the person opens another project.
        openInStore(opened, 'other')
      }
      return write(path, data)
    })

    const made = createLevelFile(
      'Arena',
      { template: 'thirdPerson', open: false },
      async () => true,
    )

    await expect(made).rejects.toThrow(ProjectChanged)
    expect(laid).toHaveLength(1)
    expect(await opened.list('')).toEqual([])
    expect(await left.stat('Scenes/Arena.scene.json')).toBeNull()
  })
})
