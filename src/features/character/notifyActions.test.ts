// @vitest-environment jsdom
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { registerActions, runAction } from '@/core/actions/registry'
import { libraryWalk } from '@/runtime/animation/motion-fixtures'
import { readMotion, writeMotion } from '@/runtime/animation/motionGlb'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import type { FileSystem } from '@/vfs/types'
import { readClipNotifies } from './motionNotifies'
import { NOTIFY_ACTIONS } from './notifyActions'
import { profileEdits } from './profileEdits'

const HERO = 'Models/Hero/native/full/manifest.json'
const FILE = 'Animations/Walk.glb'
let fs: FileSystem

const ok = async (name: string, input: unknown) => {
  const result = await runAction(name, input)
  if (!result.ok) throw new Error(result.error)
  return result.data
}

const inFile = async () => readMotion(await fs.read(FILE)).clips[0]?.notifies ?? []

beforeAll(() => registerActions(NOTIFY_ACTIONS))

beforeEach(async () => {
  fs = memoryFileSystem()
  useProjectStore.setState({ fs })
  await fs.write(FILE, writeMotion(libraryWalk()))
})

describe("a motion's notifies, by action", () => {
  it('adds one into the file, inside the clip — one step of the tab’s history', async () => {
    // `as`: the id the action answers.
    const made = (await ok('character.addNotify', {
      model: HERO,
      file: FILE,
      time: 3,
      name: 'Land',
    })) as { id: string }
    expect(await inFile()).toEqual([{ id: made.id, name: 'Land', time: 1 }])
    expect(profileEdits.undo(HERO)).toBe(true)
    await readClipNotifies(FILE)
    expect(await inFile()).toEqual([])
  })

  it('moves, renames and removes one, each written into the file', async () => {
    // `as`: the id the action answers.
    const { id } = (await ok('character.addNotify', { model: HERO, file: FILE, time: 0.5 })) as {
      id: string
    }
    await ok('character.editNotify', { model: HERO, file: FILE, id, time: 0.25, name: 'Step' })
    expect(await inFile()).toEqual([{ id, name: 'Step', time: 0.25 }])
    await ok('character.removeNotify', { model: HERO, file: FILE, ids: [id] })
    expect(await ok('character.listNotifies', { model: HERO, file: FILE })).toMatchObject({
      duration: 1,
      notifies: [],
    })
  })

  it('needs a file when the tab shows none', async () => {
    const result = await runAction('character.listNotifies', { model: HERO })
    expect(result.ok).toBe(false)
  })
})
