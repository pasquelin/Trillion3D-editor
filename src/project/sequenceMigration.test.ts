import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import type { World } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import { i18n } from '@/i18n/i18n'
import { createActor, emptyLevel } from '@/model/factory'
import { MAX_PLAY_RATE, parseLevel, type ActorOf, type Level } from '@/model/level'
import { emptySequence } from '@/model/sequence'
import { sequenceOf } from '@/model/sequenceFile'
import { createGameSequences } from '@/runtime/sequences'
import { clearLog, useLogStore } from '@/stores/editor'
import {
  closeLevelDocument,
  closeLevelDocuments,
  editLevel,
  isDocumentDirty,
  modelDocumentKey,
  openLevel,
  parkLevelDocument,
  revertLevel,
  SCENE_DOCUMENT,
  showLevelDocument,
  undoLevel,
  useLevelStore,
} from '@/stores/level'
import { projectListing } from '@/features/content/fileOps'
import { onFileChange, useProjectStore, watchedFileSystem } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { openInStore } from '@/testing/project-fixtures'
import { readJson, type FileSystem } from '@/vfs/types'
import { isSavingLevel, saveLevel } from './levelFiles'
import { READ_AT_ONCE } from './storedPaths'
import { settleSequenceFile, settleSequencePlayers } from './sequenceMigration'

const SCENE = 'Scenes/Main.scene.json'
const INTRO = 'Sequences/Intro.seq.json'
const LOOP = 'Sequences/Loop.seq.json'
const PLAIN = 'Sequences/Plain.seq.json'
const LOST = 'Sequences/Lost.seq.json'

const level = { ...emptyLevel('Main'), actors: [createActor('camera', { name: 'Cam' })] }

const TOWN = { id: 'town', name: 'Town' }

/** A sequence file of version 1, which said how it plays. */
const oldSequence = (levelId: string | null, playback: Record<string, unknown>) =>
  JSON.stringify({ ...emptySequence('intro', levelId), version: 1, loop: false, ...playback })

function project(): FileSystem {
  return memoryFileSystem({
    [SCENE]: JSON.stringify(level),
    [INTRO]: oldSequence(level.id, { playOnStart: true, loop: true, playRate: 2 }),
    [LOOP]: oldSequence(level.id, { playOnStart: false, loop: true, pauseAtEnd: true }),
    [PLAIN]: oldSequence(level.id, { playOnStart: false }),
    [LOST]: oldSequence('a scene gone', { playOnStart: true }),
  })
}

const playersIn = async (fs: FileSystem, scene = SCENE): Promise<ActorOf<'sequencePlayer'>[]> => {
  const read = parseLevel(await readJson(fs, scene))
  if (!read.ok) throw new Error(read.error)
  return read.level.actors.filter(
    (actor): actor is ActorOf<'sequencePlayer'> => actor.kind === 'sequencePlayer',
  )
}

/** The sequences a level the editor holds plays by its Sequence Players. */
const playersOf = (held: Level | null): (string | undefined)[] =>
  held?.actors.flatMap(actor => (actor.kind === 'sequencePlayer' ? [actor.sequence] : [])) ?? []

/** What the Output Log says, in order. */
const said = () => useLogStore.getState().entries.map(entry => entry.text)

/** `fs`, its writes noted in `written` by path. */
function noting(fs: FileSystem, written: string[]): FileSystem {
  return {
    ...fs,
    write: async (path, data) => {
      written.push(path)
      await fs.write(path, data)
    },
  }
}

beforeEach(() => clearLog())

describe('a project whose sequences said how they play', () => {
  it('plays each in its scene by a Sequence Player, as its file said', async () => {
    const fs = project()
    await settleSequencePlayers(fs, TOWN)
    const players = await playersIn(fs)
    expect(players).toHaveLength(2)
    expect(players[0]).toMatchObject({ name: 'Intro', sequence: INTRO, loop: true, playRate: 2 })
    // Played on start: the default, nothing said.
    expect('when' in (players[0] ?? {})).toBe(false)
    // Played by scripts alone, looping and holding its end: a player waiting for a script.
    expect(players[1]).toMatchObject({
      sequence: LOOP,
      when: 'script',
      loop: true,
      pauseAtEnd: true,
    })
    expect(said()).toContain(i18n.t('project.log.sequencePlayersAdded', { name: 'Town', count: 2 }))
  })

  it('writes each at this version, the film kept, the playback gone', async () => {
    const fs = project()
    await settleSequencePlayers(fs, TOWN)
    for (const path of [INTRO, LOOP, PLAIN, LOST]) {
      const file = await readJson(fs, path)
      expect(file, path).toMatchObject({ version: 2 })
      expect(file, path).not.toHaveProperty('loop')
      expect(file, path).not.toHaveProperty('playOnStart')
      expect(sequenceOf(file).levelId).not.toBeUndefined()
    }
  })

  it('says what had no scene to go to, and adds nothing on the next opening', async () => {
    const fs = project()
    await settleSequencePlayers(fs, TOWN)
    expect(said().some(text => text.includes(LOST))).toBe(true)
    await settleSequencePlayers(fs, TOWN)
    expect(await playersIn(fs)).toHaveLength(2)
  })

  // Compared as written, a player naming `/Sequences/Intro.seq.json` was taken for none.
  it('adds no second player where the scene holds one of that sequence already', async () => {
    const own = { ...createActor('sequencePlayer', { name: 'Mine' }), sequence: ` /${INTRO}` }
    const fs = memoryFileSystem({
      [SCENE]: JSON.stringify({ ...level, actors: [...level.actors, own] }),
      [INTRO]: oldSequence(level.id, { playOnStart: true }),
    })
    const written: string[] = []
    await settleSequencePlayers(noting(fs, written), TOWN)
    expect((await playersIn(fs)).map(player => player.name)).toEqual(['Mine'])
    expect(await readJson(fs, INTRO)).toMatchObject({ version: 2 })
    // Nothing added, nothing written: a scene is no file to touch at every opening.
    expect(written).toEqual([INTRO])
    expect(said()).toEqual([])
  })

  // The scene's id is the sequence's tie to it, and a scene copied as a file keeps it: the game
  // played the sequence in each.
  it('plays it in every scene of its id', async () => {
    const COPY = 'Scenes/Copy.scene.json'
    const fs = memoryFileSystem({
      [SCENE]: JSON.stringify(level),
      [COPY]: JSON.stringify(level),
      [INTRO]: oldSequence(level.id, { playOnStart: true }),
    })
    await settleSequencePlayers(fs, TOWN)
    expect((await playersIn(fs)).map(player => player.sequence)).toEqual([INTRO])
    expect((await playersIn(fs, COPY)).map(player => player.sequence)).toEqual([INTRO])
    expect(said()).toContain(i18n.t('project.log.sequencePlayersAdded', { name: 'Town', count: 2 }))
  })

  // Read again in its turn with every player there, the scene was written all the same.
  it('writes no scene that took its players while it waited for its turn', async () => {
    const fs = memoryFileSystem({
      [SCENE]: JSON.stringify(level),
      [INTRO]: oldSequence(level.id, { playOnStart: true }),
    })
    const own = { ...createActor('sequencePlayer', { name: 'Mine' }), sequence: INTRO }
    let walked = false
    const written: string[] = []
    // Another tab places it once the walk read the scene, before this settlement's turn.
    const racing: FileSystem = {
      ...noting(fs, written),
      read: async path => {
        const data = await fs.read(path)
        if (path === SCENE && !walked) {
          walked = true
          await fs.write(SCENE, JSON.stringify({ ...level, actors: [...level.actors, own] }))
        }
        return data
      },
    }
    await settleSequencePlayers(racing, TOWN)
    expect((await playersIn(fs)).map(player => player.name)).toEqual(['Mine'])
    expect(written).toEqual([INTRO])
  })

  // Read as it was, a rate past the player's bounds was refused by the scene's edit: every
  // sequence of version 1 of that scene stayed so, opening after opening.
  it('plays a sequence of a rate past the bounds at the fastest a player runs', async () => {
    const fs = memoryFileSystem({
      [SCENE]: JSON.stringify(level),
      [INTRO]: oldSequence(level.id, { playOnStart: true, playRate: 1e6 }),
      [LOOP]: oldSequence(level.id, { playOnStart: true }),
    })
    await settleSequencePlayers(fs, TOWN)
    expect((await playersIn(fs)).map(player => [player.sequence, player.playRate])).toEqual([
      [INTRO, MAX_PLAY_RATE],
      [LOOP, undefined],
    ])
    expect(await readJson(fs, INTRO)).toMatchObject({ version: 2 })
  })

  it('names the project, not a scene, when it cannot even look for its sequences', async () => {
    const fs: FileSystem = {
      ...project(),
      list: async () => {
        throw new Error('The disk is gone')
      },
    }
    await settleSequencePlayers(fs, TOWN)
    expect(said()).toEqual([
      i18n.t('project.log.sequencePlayersFailed', { name: 'Town', error: 'The disk is gone' }),
    ])
  })

  it('keeps a sequence as it was where its scene cannot be written: the next opening retries', async () => {
    const fs = project()
    const refusing: FileSystem = {
      ...fs,
      write: async (path, data) => {
        if (path === SCENE) throw new Error('The disk is full')
        await fs.write(path, data)
      },
    }
    await settleSequencePlayers(refusing, TOWN)
    expect(await readJson(fs, INTRO)).toMatchObject({ version: 1, playOnStart: true })
    // What had nothing to move is written all the same.
    expect(await readJson(fs, PLAIN)).toMatchObject({ version: 2 })
    // None was added: the log does not say two were.
    expect(said().some(text => text.startsWith(SCENE))).toBe(true)
    expect(said()).not.toContain(
      i18n.t('project.log.sequencePlayersAdded', { name: 'Town', count: 2 }),
    )
  })

  // Its scene unread was taken for a scene gone: the playback was said dropped, and written away.
  it('keeps a sequence as it was while a scene cannot be read: it may be that one’s', async () => {
    const HOUSE = 'Scenes/House.scene.json'
    const fs = memoryFileSystem({
      [SCENE]: JSON.stringify(level),
      [HOUSE]: '{ "id": "house", broken',
      [INTRO]: oldSequence('house', { playOnStart: true }),
      [LOOP]: oldSequence(level.id, { playOnStart: true }),
    })
    await settleSequencePlayers(fs, TOWN)
    expect(await readJson(fs, INTRO)).toMatchObject({ version: 1, playOnStart: true })
    // The scene to blame named, with the sequences it holds back, none said dropped.
    expect(said()).toHaveLength(2)
    expect(said().some(text => text.startsWith(HOUSE) && text.includes(INTRO))).toBe(true)
    // The scenes that read take theirs.
    expect((await playersIn(fs)).map(player => player.sequence)).toEqual([LOOP])
    expect(await readJson(fs, LOOP)).toMatchObject({ version: 2 })
  })

  // The upgrade was written from what the walk had read: a save landing meanwhile was lost.
  it('upgrades each sequence as it stands in its turn: a save landed meanwhile is kept', async () => {
    const fs = project()
    const saved = JSON.stringify({ ...emptySequence('intro', level.id), fps: 50 })
    // The scene written, a save of the intro lands before the intro's own turn comes.
    const racing: FileSystem = {
      ...fs,
      write: async (path, data) => {
        await fs.write(path, data)
        if (path === SCENE) await fs.write(INTRO, saved)
      },
    }
    await settleSequencePlayers(racing, TOWN)
    expect(await readJson(fs, INTRO)).toMatchObject({ version: 2, fps: 50 })
  })

  // Every sequence file of the project was opened at once, however many there were.
  it('reads the sequences a few at a time', async () => {
    const files: Record<string, string> = { [SCENE]: JSON.stringify(level) }
    for (let at = 0; at < READ_AT_ONCE * 3; at++)
      files[`Sequences/Shot${at}.seq.json`] = oldSequence(level.id, { playOnStart: false })
    const disk = memoryFileSystem(files)
    let open = 0
    let most = 0
    const fs: FileSystem = {
      ...disk,
      read: async path => {
        open += 1
        most = Math.max(most, open)
        try {
          await new Promise(resolve => setTimeout(resolve, 0))
          return await disk.read(path)
        } finally {
          open -= 1
        }
      },
    }
    await settleSequencePlayers(fs, TOWN)
    expect(most).toBeLessThanOrEqual(READ_AT_ONCE)
    expect(await readJson(disk, 'Sequences/Shot0.seq.json')).toMatchObject({ version: 2 })
  })

  // An opening walked the whole project for its sequences, though the browser had just listed it.
  it('looks for its sequences in the project’s shared listing, walking nothing more', async () => {
    const disk = project()
    let listed = 0
    const fs = watchedFileSystem({
      ...disk,
      list: async path => {
        listed += 1
        return disk.list(path)
      },
    })
    await projectListing(fs)
    listed = 0
    await settleSequencePlayers(fs, TOWN)
    expect(listed).toBe(0)
    expect(await playersIn(disk)).toHaveLength(2)
  })

  // Each of its five writes had every panel list the project again.
  it('has the project listed again once for all it writes, each write still told', async () => {
    const fs = watchedFileSystem(project())
    const told: string[] = []
    const stop = onFileChange(change => void told.push(change.path))
    const before = useProjectStore.getState().filesRevision
    await settleSequencePlayers(fs, TOWN)
    stop()
    expect(useProjectStore.getState().filesRevision).toBe(before + 1)
    expect(told).toHaveLength(5)
  })

  // Each tab kept its own turns: both read the scene before the other wrote it, and both wrote it.
  it('settles once when two tabs open the project at once: the second finds it settled', async () => {
    const disk = project()
    const written: string[] = []
    // Each read of the scene waits a moment for the other tab's: read together, both lack the
    // player.
    let partner: (() => void) | null = null
    const fs: FileSystem = {
      ...noting(disk, written),
      read: async path => {
        if (path === SCENE) {
          const met = partner
          if (met) {
            partner = null
            met()
          } else
            await new Promise<void>(resolve => {
              partner = resolve
              setTimeout(resolve, 20)
            })
        }
        return disk.read(path)
      },
    }
    // The browser's Web Locks, which Node gives only from 24: one holder per name, the others
    // waiting their turn.
    if (!('locks' in navigator)) {
      const held = new Map<string, Promise<unknown>>()
      const request = (name: string, task: () => Promise<unknown>) => {
        const turn = (held.get(name) ?? Promise.resolve()).then(task, task)
        held.set(
          name,
          turn.catch(() => undefined),
        )
        return turn
      }
      Object.defineProperty(navigator, 'locks', { value: { request }, configurable: true })
      onTestFinished(() => {
        delete (navigator as { locks?: unknown }).locks
      })
    }
    // The other tab: its own modules, its own turns per file.
    vi.resetModules()
    const other = await import('./sequenceMigration')
    await Promise.all([settleSequencePlayers(fs, TOWN), other.settleSequencePlayers(fs, TOWN)])
    expect((await playersIn(disk)).map(player => player.sequence)).toEqual([INTRO, LOOP])
    expect(written.filter(path => path === SCENE)).toHaveLength(1)
  })

  it('still plays the intro as its scene starts, once the project has opened', async () => {
    const fs = project()
    await settleSequencePlayers(fs, TOWN)
    const sequences = createGameSequences(
      [{ path: INTRO, sequence: sequenceOf(await readJson(fs, INTRO)) }],
      { players: await playersIn(fs), avatar: null },
      {
        lockControls: () => {},
        hideAvatar: () => {},
        hideHud: () => {},
        driveAvatar: () => {},
        pressed: () => false,
        on: () => () => {},
        loadScene: () => {},
        blendReads: () => {},
      },
      {
        // `as`: the engine is only asked for once a sequence plays, which it may fail at here.
        engine: { camera: { perspective: () => ({}) } } as unknown as Engine,
        world: {} as unknown as World,
        bound: () => null,
        model: () => null,
        emit: vi.fn(),
        log: vi.fn(),
      },
    )
    // The game begins: its start players play.
    sequences.start()
    expect(sequences.find('Intro')).toMatchObject({ playing: true, loop: true })
    sequences.dispose()
  })
})

describe('a sequence of version 1 arriving once the project is open', () => {
  afterEach(() => openInStore(null))

  // Read as this version, its playback was lost the first time it was saved.
  it('is played by a player of its scene, the scene open in the editor taking it too', async () => {
    const fs = memoryFileSystem({ [SCENE]: JSON.stringify(level) })
    openInStore(fs)
    openLevel(SCENE, level)
    editLevel('test', held => ({ ...held, name: 'Edited' }))
    await fs.write(INTRO, oldSequence(level.id, { playOnStart: true, loop: true }))

    await settleSequenceFile(fs, INTRO, TOWN)

    expect(await playersIn(fs)).toMatchObject([{ sequence: INTRO, loop: true }])
    const held = useLevelStore.getState().level
    expect(held?.actors.filter(actor => actor.kind === 'sequencePlayer')).toMatchObject([
      { sequence: INTRO, loop: true },
    ])
    // Still unsaved: its own edit is still to be saved, the player with it.
    expect(isDocumentDirty(useLevelStore.getState(), SCENE_DOCUMENT)).toBe(true)
    expect(await readJson(fs, INTRO)).toMatchObject({ version: 2 })
    closeLevelDocument(SCENE_DOCUMENT)
  })

  // Undone, the player was gone from the scene while the sequence on disk had lost its playback:
  // saving the scene then lost it for good.
  it('gives the open scene its player as if read with it: no undo takes it away', async () => {
    const fs = memoryFileSystem({ [SCENE]: JSON.stringify(level) })
    openInStore(fs)
    openLevel(SCENE, level)
    editLevel('test', held => ({ ...held, name: 'Edited' }))
    await fs.write(INTRO, oldSequence(level.id, { playOnStart: true }))

    await settleSequenceFile(fs, INTRO, TOWN)

    // The scene's own edit is its only step: undone, the scene is as read, the player in it.
    expect(undoLevel()).toBe(true)
    expect(undoLevel()).toBe(false)
    const state = useLevelStore.getState()
    expect(state.level?.name).toBe('Main')
    expect(playersOf(state.level)).toEqual([INTRO])
    expect(isDocumentDirty(state, SCENE_DOCUMENT)).toBe(false)
    closeLevelDocument(SCENE_DOCUMENT)
  })

  it('gives it to the open scene waiting behind a model too, « Don’t save » keeping it', async () => {
    const fs = memoryFileSystem({ [SCENE]: JSON.stringify(level) })
    openInStore(fs)
    openLevel(SCENE, level)
    editLevel('test', held => ({ ...held, name: 'Edited' }))
    const model = modelDocumentKey('Models/Car.glb')
    parkLevelDocument(model, 'Models/Car.glb', emptyLevel('Car'))
    showLevelDocument(model)
    await fs.write(INTRO, oldSequence(level.id, { playOnStart: true }))

    await settleSequenceFile(fs, INTRO, TOWN)

    showLevelDocument(SCENE_DOCUMENT)
    expect(isDocumentDirty(useLevelStore.getState(), SCENE_DOCUMENT)).toBe(true)
    revertLevel()
    const state = useLevelStore.getState()
    expect(state.level?.name).toBe('Main')
    expect(playersOf(state.level)).toEqual([INTRO])
    closeLevelDocuments()
  })

  it('leaves a clean scene in the editor clean, and a file of this version alone', async () => {
    const fs = memoryFileSystem({ [SCENE]: JSON.stringify(level) })
    openLevel(SCENE, level)
    await fs.write(INTRO, oldSequence(level.id, { playOnStart: true }))
    const written: string[] = []

    await settleSequenceFile(noting(fs, written), INTRO, TOWN)
    await settleSequenceFile(noting(fs, written), INTRO, TOWN)

    expect(isDocumentDirty(useLevelStore.getState(), SCENE_DOCUMENT)).toBe(false)
    expect((await playersIn(fs)).map(player => player.sequence)).toEqual([INTRO])
    // The second time, the file is of this version: nothing is written.
    expect(written).toEqual([SCENE, INTRO])
    closeLevelDocument(SCENE_DOCUMENT)
  })

  // Read back as a change from outside, the open scene lost its history to the player's write.
  it('writes the open scene as the editor’s own write: it is not read back over its history', async () => {
    const fs = memoryFileSystem({ [SCENE]: JSON.stringify(level) })
    openLevel(SCENE, level)
    await fs.write(INTRO, oldSequence(level.id, { playOnStart: true }))
    const own: boolean[] = []
    const heard: FileSystem = {
      ...fs,
      write: async (path, data) => {
        await fs.write(path, data)
        // What the scene's reread asks as the write is told (`documentKinds.ts`).
        if (path === SCENE) own.push(isSavingLevel(SCENE))
      },
    }

    await settleSequenceFile(heard, INTRO, TOWN)

    expect(own).toEqual([true])
    closeLevelDocument(SCENE_DOCUMENT)
  })

  // A save of the scene landing after the player's write wrote the scene without it, while the
  // scene said it was saved with it.
  it('takes turns with a save of the scene: the file and the scene both keep the player', async () => {
    const disk = memoryFileSystem({ [SCENE]: JSON.stringify(level) })
    let land = () => {}
    const landed = new Promise<void>(resolve => (land = resolve))
    let first = true
    const fs: FileSystem = {
      ...disk,
      write: async (path, data) => {
        // The save's write, held back while the settlement runs.
        if (path === SCENE && first) {
          first = false
          await landed
        }
        await disk.write(path, data)
      },
    }
    openInStore(fs)
    openLevel(SCENE, level)
    editLevel('test', held => ({ ...held, name: 'Edited' }))
    await disk.write(INTRO, oldSequence(level.id, { playOnStart: true }))

    const saving = saveLevel()
    const settling = settleSequenceFile(fs, INTRO, TOWN)
    await new Promise(resolve => setTimeout(resolve, 0))
    land()
    await Promise.all([saving, settling])

    expect((await playersIn(disk)).map(player => player.sequence)).toEqual([INTRO])
    expect(playersOf(useLevelStore.getState().level)).toEqual([INTRO])
    expect(isDocumentDirty(useLevelStore.getState(), SCENE_DOCUMENT)).toBe(false)
    closeLevelDocument(SCENE_DOCUMENT)
  })

  // Another project opened meanwhile, its scene at the same path, took the last one's player.
  it('gives no player to a scene of another project opened while it settled', async () => {
    const disk = memoryFileSystem({ [SCENE]: JSON.stringify(level) })
    const fs: FileSystem = {
      ...disk,
      write: async (path, data) => {
        // The person opens another project as the player is written, its scene at the same path.
        if (path === SCENE) {
          openInStore(memoryFileSystem({ [SCENE]: JSON.stringify(level) }), 'other')
          openLevel(SCENE, level)
        }
        await disk.write(path, data)
      },
    }
    openInStore(fs)
    openLevel(SCENE, level)
    await disk.write(INTRO, oldSequence(level.id, { playOnStart: true }))

    await settleSequenceFile(fs, INTRO, TOWN)

    expect((await playersIn(disk)).map(player => player.sequence)).toEqual([INTRO])
    expect(playersOf(useLevelStore.getState().level)).toEqual([])
    closeLevelDocuments()
  })
})

// Another tab holding the scene open kept it without the player, and its next save dropped it.
describe('a scene another tab holds open while a settlement adds its players', () => {
  const CHANNEL = 'trillion3d.files'

  it('tells the other tabs which players it added to which scene', async () => {
    const fs = watchedFileSystem(project(), { id: TOWN.id, storage: 'memory' })
    const tab = new BroadcastChannel(CHANNEL)
    const heard: unknown[] = []
    tab.addEventListener('message', ({ data }: MessageEvent<unknown>) => heard.push(data))

    await settleSequencePlayers(fs, TOWN)

    await vi.waitFor(() =>
      expect(heard).toContainEqual({
        project: TOWN.id,
        scene: SCENE,
        actors: [
          expect.objectContaining({ kind: 'sequencePlayer', sequence: INTRO }),
          expect.objectContaining({ kind: 'sequencePlayer', sequence: LOOP }),
        ],
      }),
    )
    tab.close()
  })

  it('takes in the players another tab added to its open scene: no step, unsaved as it was', async () => {
    const fs = watchedFileSystem(memoryFileSystem({ [SCENE]: JSON.stringify(level) }), {
      id: TOWN.id,
      storage: 'memory',
    })
    openInStore(fs, TOWN.id)
    openLevel(SCENE, level)
    editLevel('test', held => ({ ...held, name: 'Edited' }))
    const player = { ...createActor('sequencePlayer', { name: 'Intro' }), sequence: INTRO }
    const tab = new BroadcastChannel(CHANNEL)

    tab.postMessage({ project: 'another', scene: SCENE, actors: [player] })
    tab.postMessage({ project: TOWN.id, scene: 'Scenes/Other.scene.json', actors: [player] })
    tab.postMessage({ project: TOWN.id, scene: SCENE, actors: [player, { kind: 'nonsense' }] })
    tab.postMessage({ project: TOWN.id, scene: SCENE, actors: [player] })

    await vi.waitFor(() => expect(playersOf(useLevelStore.getState().level)).toEqual([INTRO]))
    await new Promise(resolve => setTimeout(resolve, 10))
    expect(playersOf(useLevelStore.getState().level)).toEqual([INTRO])
    expect(isDocumentDirty(useLevelStore.getState(), SCENE_DOCUMENT)).toBe(true)
    // Its own edit is its only step; undone, the player stays, as « Don't save » keeps it.
    expect(undoLevel()).toBe(true)
    expect(undoLevel()).toBe(false)
    expect(playersOf(useLevelStore.getState().level)).toEqual([INTRO])
    tab.close()
    closeLevelDocuments()
    openInStore(null)
  })
})
