import { afterEach, describe, expect, it, vi } from 'vitest'
import { isRecord } from '@shared/guards'
import { i18n } from '@/i18n/i18n'
import { emptyLevel } from '@/model/factory'
import { emptySequence } from '@/model/sequence'
import { projectFs, useProjectStore, watchedFileSystem } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { readJson, type FileSystem } from '@/vfs/types'
import { sequenceDocuments } from './sequenceDocuments'

const SCENE = 'Scenes/Main.scene.json'
const INTRO = 'Sequences/Intro.seq.json'
const level = emptyLevel('Main')

/** A sequence of version 1, which said it plays as its scene starts. */
const oldIntro = JSON.stringify({
  ...emptySequence('intro', level.id),
  version: 1,
  loop: false,
  playOnStart: true,
})

/** The sequences the scene file's Sequence Players play. */
async function playedIn(fs: FileSystem): Promise<unknown[]> {
  const scene = await readJson(fs, SCENE)
  const actors = isRecord(scene) && Array.isArray(scene.actors) ? scene.actors : []
  return actors.flatMap(actor =>
    isRecord(actor) && actor.kind === 'sequencePlayer' ? [actor.sequence] : [],
  )
}

/** Its file of this version, and its scene's player of it. */
async function settled(fs: FileSystem): Promise<void> {
  await vi.waitFor(async () => expect(await readJson(fs, INTRO)).toMatchObject({ version: 2 }))
  expect(await playedIn(fs)).toEqual([INTRO])
}

afterEach(() => sequenceDocuments.forget(INTRO))

// Read as this version, a file of version 1 met after the opening lost its playback once saved.
describe('a Level Sequence of version 1 met in the open project', () => {
  it('gets a player in its scene once written there: an import, an agent’s write', async () => {
    const disk = memoryFileSystem({ [SCENE]: JSON.stringify(level) })
    useProjectStore.setState({ fs: watchedFileSystem(disk) })

    await projectFs().write(INTRO, oldIntro)

    await settled(disk)
  })

  it('gets a player in its scene once read: a folder changed outside the editor', async () => {
    const disk = memoryFileSystem({ [SCENE]: JSON.stringify(level), [INTRO]: oldIntro })
    useProjectStore.setState({ fs: watchedFileSystem(disk) })

    await sequenceDocuments.ensure(INTRO)

    await settled(disk)
  })

  // Read as this version, saving it wrote it so, and its playback was gone for good.
  it('is not saved while its scene could not take its player: it says why', async () => {
    const disk = memoryFileSystem({ [SCENE]: JSON.stringify(level), [INTRO]: oldIntro })
    const locked: FileSystem = {
      ...disk,
      write: async (path, data) => {
        if (path === SCENE) throw new Error('The disk is read-only')
        await disk.write(path, data)
      },
    }
    useProjectStore.setState({ fs: watchedFileSystem(locked) })
    await sequenceDocuments.ensure(INTRO)

    const saved = await sequenceDocuments.save(INTRO)

    expect(saved).toEqual({
      ok: false,
      reason: i18n.t('sequenceEditor.legacyUnsavedScenes', { scenes: SCENE }),
    })
    expect(await readJson(disk, INTRO)).toMatchObject({ version: 1, playOnStart: true })
  })

  // A scene that cannot be read holds back every sequence whose scene was not found: unnamed, the
  // refusal left the person looking for which file to mend.
  it('names the scene that cannot be read when it holds the save back', async () => {
    const HOUSE = 'Scenes/House.scene.json'
    const disk = memoryFileSystem({
      [SCENE]: JSON.stringify(level),
      [HOUSE]: '{ "id": "house", broken',
      [INTRO]: JSON.stringify({ ...JSON.parse(oldIntro), levelId: 'house' }),
    })
    useProjectStore.setState({ fs: watchedFileSystem(disk) })
    await sequenceDocuments.ensure(INTRO)

    const saved = await sequenceDocuments.save(INTRO)

    expect(saved).toEqual({
      ok: false,
      reason: i18n.t('sequenceEditor.legacyUnsavedScenes', { scenes: HOUSE }),
    })
  })

  // Read as of version 1 in the last project, the file at that path in this one was settled again
  // before each of its saves.
  it('says nothing of the last project’s file at the same path once another opens', async () => {
    const locked = memoryFileSystem({ [SCENE]: JSON.stringify(level), [INTRO]: oldIntro })
    useProjectStore.setState({
      fs: watchedFileSystem({
        ...locked,
        write: async () => {
          throw new Error('The disk is read-only')
        },
      }),
    })
    await sequenceDocuments.ensure(INTRO)
    expect((await sequenceDocuments.save(INTRO)).ok).toBe(false)
    sequenceDocuments.forget(INTRO)
    const disk = memoryFileSystem({ [SCENE]: JSON.stringify(level) })
    let reads = 0
    useProjectStore.setState({
      fs: watchedFileSystem({
        ...disk,
        read: async path => {
          if (path === INTRO) reads += 1
          return disk.read(path)
        },
      }),
    })
    // Made here, never read: nothing of this project says it is of version 1.
    await sequenceDocuments.create(INTRO, emptySequence('intro', level.id))
    reads = 0

    expect(await sequenceDocuments.save(INTRO)).toEqual({ ok: true })
    expect(reads).toBe(0)
  })
})

describe('a Level Sequence settled to this version', () => {
  // Its upgrade, heard as a write, began a second settlement: a lock taken, the file read again.
  it('is not read back for the version its settlement wrote it at', async () => {
    const disk = memoryFileSystem({ [SCENE]: JSON.stringify(level) })
    let upgraded = false
    let readsSince = 0
    useProjectStore.setState({
      fs: watchedFileSystem({
        ...disk,
        write: async (path, data) => {
          await disk.write(path, data)
          if (path !== INTRO) return
          const written = await readJson(disk, INTRO)
          upgraded ||= isRecord(written) && written.version === 2
        },
        read: async path => {
          if (upgraded && path === INTRO) readsSince += 1
          return disk.read(path)
        },
      }),
    })

    await projectFs().write(INTRO, oldIntro)
    await settled(disk)
    await new Promise(resolve => setTimeout(resolve, 20))

    expect(readsSince).toBe(0)
  })

  // Heard while the upgrade was written, it was taken for that write: left of version 1 on disk.
  it('settles a file of version 1 written again while its upgrade was written', async () => {
    const disk = memoryFileSystem({ [SCENE]: JSON.stringify(level) })
    let again = true
    useProjectStore.setState({
      fs: watchedFileSystem({
        ...disk,
        write: async (path, data) => {
          await disk.write(path, data)
          const written = path === INTRO ? await readJson(disk, INTRO) : null
          if (!again || !isRecord(written) || written.version !== 2) return
          again = false
          // An agent's write of version 1, landing over the upgrade before it is told.
          await projectFs().write(INTRO, oldIntro)
        },
      }),
    })

    await projectFs().write(INTRO, oldIntro)

    await vi.waitFor(async () => {
      expect(again).toBe(false)
      expect(await readJson(disk, INTRO)).toMatchObject({ version: 2 })
    })
  })
})

describe('a Level Sequence saved by the editor', () => {
  // Each save was read back once more, to be told it was of this version.
  it('is not read back for the version it is written at', async () => {
    const disk = memoryFileSystem({
      [SCENE]: JSON.stringify(level),
      [INTRO]: JSON.stringify(emptySequence('intro', level.id)),
    })
    let reads = 0
    useProjectStore.setState({
      fs: watchedFileSystem({
        ...disk,
        read: async path => {
          if (path === INTRO) reads += 1
          return disk.read(path)
        },
      }),
    })
    await sequenceDocuments.ensure(INTRO)
    reads = 0

    expect(await sequenceDocuments.save(INTRO)).toEqual({ ok: true })
    await new Promise(resolve => setTimeout(resolve, 0))

    expect(reads).toBe(0)
  })
})
