// @vitest-environment jsdom
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { registerActions, runAction } from '@/core/actions/registry'
import { avatarScenes } from '@/features/avatar/avatarScene'
import { openFile } from '@/features/document/documentKinds'
import { EDITOR_ACTIONS } from '@/features/editor/actions'
import { modelScenes } from '@/features/model/modelScene'
import { avatarFileOf, avatarText } from '@/model/avatar'
import { createActor, emptyLevel } from '@/model/factory'
import type { Project } from '@/model/project'
import { storedRecentDocuments, storeRecentDocuments } from '@/project/recentDocuments'
import { closeLevel, moveLevelDocument, openLevel, SCENE_DOCUMENT } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { documentsCentre } from '@/testing/documentsCentre-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { followOpenDocuments } from './Document/documentFollow'
import { openDocument, openDocumentBehind, openLoadedDocument, setDocumentsApi } from './documents'
import {
  noteRecentDocument,
  pruneRecentDocuments,
  RECENT_DOCUMENTS,
  recentDocumentsIn,
  startRecentDocuments,
} from './recentDocuments'

// `as`: only its id counts here, and a whole project document would say nothing more.
const project = (id: string) => ({ id }) as Project

const ID = 'p_recent'
const material = (n: number) => `Materials/M${n}.mtlx`
const HUD = 'GUI/Hud.ui.json'
const paths = () => storedRecentDocuments(ID).map(held => held.path)

beforeEach(() => {
  localStorage.clear()
  useProjectStore.setState({ project: project(ID), fs: null, opening: false })
})

afterEach(() => {
  setDocumentsApi(null)
  closeLevel()
})

afterAll(() => useProjectStore.setState({ project: null, fs: null }))

describe('the recent documents of a project', () => {
  it('keeps the last opened first, each file once, eight at most', () => {
    for (let n = 1; n <= 10; n++) noteRecentDocument(ID, { kind: 'material', path: material(n) })
    noteRecentDocument(ID, { kind: 'material', path: material(5) })

    expect(RECENT_DOCUMENTS).toBe(8)
    expect(paths()).toEqual([5, 10, 9, 8, 7, 6, 4, 3].map(material))
  })

  it('keeps one entry for a file seen in two views, under the view opened last', () => {
    noteRecentDocument(ID, { kind: 'inputMap', path: 'Input/Player.input.json' })
    noteRecentDocument(ID, { kind: 'code', path: 'Input/Player.input.json' })

    expect(storedRecentDocuments(ID)).toEqual([{ kind: 'code', path: 'Input/Player.input.json' }])
  })

  it('is kept per project', () => {
    noteRecentDocument(ID, { kind: 'material', path: material(1) })
    noteRecentDocument('p_other', { kind: 'material', path: material(2) })

    expect(paths()).toEqual([material(1)])
  })

  it('keeps, unshown, an entry of a kind this build does not know: another build wrote it', async () => {
    storeRecentDocuments(ID, [{ kind: 'futureKind', path: 'Future/One.future.json' }])

    noteRecentDocument(ID, { kind: 'material', path: material(1) })
    const listed = await recentDocumentsIn(memoryFileSystem({ [material(1)]: '' }), ID)

    expect(paths()).toEqual([material(1), 'Future/One.future.json'])
    expect(listed.map(held => held.path)).toEqual([material(1)])
  })

  it('shows eight of its own kinds beside those of another build, which it keeps bounded too', async () => {
    const future = (n: number) => ({ kind: 'futureKind', path: `Future/F${n}.future.json` })
    // Written last by another build: its kinds stand before this build's.
    storeRecentDocuments(ID, [
      ...[1, 2].map(future),
      ...[8, 7, 6, 5, 4, 3, 2, 1].map(n => ({ kind: 'material', path: material(n) })),
    ])
    const files = Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => [material(n), '']))

    noteRecentDocument(ID, { kind: 'material', path: material(9) })
    const listed = await recentDocumentsIn(memoryFileSystem(files), ID)

    expect(listed.map(held => held.path)).toEqual([9, 8, 7, 6, 5, 4, 3, 2].map(material))
    expect(paths()).toContain(future(1).path)
    expect(paths()).toContain(future(2).path)

    storeRecentDocuments(ID, [3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(future))
    noteRecentDocument(ID, { kind: 'material', path: material(1) })
    expect(storedRecentDocuments(ID).filter(one => one.kind === 'futureKind')).toHaveLength(
      RECENT_DOCUMENTS,
    )
  })
})

describe('what counts as opening a document', () => {
  it('notes a tab laid down, not one only brought forward', () => {
    documentsCentre()
    const stop = startRecentDocuments()
    openDocument('gui', HUD)
    openDocument('material', material(1))
    // Brought forward again — an edit through its file, a click on its tab: no opening.
    openDocument('gui', HUD)
    openDocumentBehind('material', material(2))
    stop()

    expect(paths()).toEqual([material(1), HUD])
  })

  it('notes a sequence laid in its tab, not the one already shown', () => {
    documentsCentre()
    const stop = startRecentDocuments()
    openDocument('levelSequence', 'Sequences/Intro.seq.json')
    noteRecentDocument(ID, { kind: 'material', path: material(1) })
    openDocument('levelSequence', 'Sequences/Intro.seq.json')
    stop()

    expect(paths()).toEqual([material(1), 'Sequences/Intro.seq.json'])
  })

  it('notes a scene opened, never the one a project opens on, nor a Play, nor a rename', () => {
    documentsCentre()
    const stop = startRecentDocuments()
    // The scene a project opens on, a reload's among them: laid down with no gesture.
    useProjectStore.setState({ opening: true })
    openLevel('Scenes/Start.scene.json', emptyLevel('Start'))
    useProjectStore.setState({ opening: false })
    expect(paths()).toEqual([])

    openLevel('Scenes/Main.scene.json', emptyLevel('Main'))
    noteRecentDocument(ID, { kind: 'material', path: material(1) })
    // Play brings the scene's tab forward; a rename keeps the same scene open.
    openDocument('level', 'Scenes/Main.scene.json')
    moveLevelDocument(SCENE_DOCUMENT, 'Scenes/Renamed.scene.json')
    stop()

    expect(paths()).toEqual([material(1), 'Scenes/Main.scene.json'])
  })

  it('notes a document read after its tab only once it is read, and only when its tab is new', async () => {
    documentsCentre()
    const stop = startRecentDocuments()
    const broken = openLoadedDocument('model', 'Models/Broken.glb', () =>
      Promise.reject(new Error('not a glTF file')),
    )
    await expect(broken).rejects.toThrow('not a glTF file')
    await openLoadedDocument('model', 'Models/Car.glb', () => Promise.resolve())
    noteRecentDocument(ID, { kind: 'material', path: material(1) })
    await openLoadedDocument('model', 'Models/Car.glb', () => Promise.resolve())
    stop()

    expect(paths()).toEqual([material(1), 'Models/Car.glb'])
  })

  it('notes a model or an avatar opened as a file once read, never one that cannot be read', async () => {
    const BROKEN = 'Models/Broken.glb'
    const HERO = 'Avatars/Hero.avatar.json'
    documentsCentre()
    useProjectStore.setState({
      fs: memoryFileSystem({
        [BROKEN]: 'not a glTF file',
        [HERO]: avatarText(avatarFileOf('Hero', [createActor('group')])),
      }),
    })
    const stop = startRecentDocuments()
    // As a double-click in the Content Browser, an agent's files.open or a recent tile opens them.
    openFile(BROKEN)
    openFile(HERO)

    await vi.waitFor(() => expect(paths()).toEqual([HERO]))
    stop()
    modelScenes.close(BROKEN)
    avatarScenes.close(HERO)
  })
})

describe('reading the list', () => {
  it('shows only what stands, an image of a model with it, and writes nothing', async () => {
    noteRecentDocument(ID, { kind: 'material', path: material(1) })
    noteRecentDocument(ID, { kind: 'image', path: 'Models/Car.glb#images/2.png' })
    noteRecentDocument(ID, { kind: 'material', path: material(2) })
    const fs = memoryFileSystem({ [material(2)]: '', 'Models/Car.glb': '' })

    const listed = await recentDocumentsIn(fs, ID)

    expect(listed.map(held => held.path)).toEqual([material(2), 'Models/Car.glb#images/2.png'])
    expect(paths()).toEqual([material(2), 'Models/Car.glb#images/2.png', material(1)])
  })

  it('fails when a file could not be looked at, rather than listing it as gone', async () => {
    noteRecentDocument(ID, { kind: 'material', path: material(1) })
    noteRecentDocument(ID, { kind: 'material', path: material(2) })
    const files = memoryFileSystem({ [material(1)]: '' })
    // Its permission taken back: the look itself fails, where a file gone answers null.
    const fs = {
      ...files,
      stat: (path: string) =>
        path === material(1)
          ? Promise.reject(new DOMException('denied', 'NotAllowedError'))
          : files.stat(path),
    }

    await expect(recentDocumentsIn(fs, ID)).rejects.toThrow()
    expect(paths()).toEqual([material(2), material(1)])
  })

  it('leaves a document moving meanwhile for its move to carry', async () => {
    noteRecentDocument(ID, { kind: 'material', path: material(1) })
    // Copied, its old file removed, the project walked: read in between, it is nowhere.
    const fs = memoryFileSystem({ 'Materials/Brick.mtlx': '' })

    await recentDocumentsIn(fs, ID)
    followOpenDocuments([{ from: material(1), to: 'Materials/Brick.mtlx' }], null, [])

    expect(paths()).toEqual(['Materials/Brick.mtlx'])
  })

  it('prunes, as the project opens, what is gone — not one whose look threw, nor one opened meanwhile', async () => {
    for (const n of [1, 2, 3]) noteRecentDocument(ID, { kind: 'material', path: material(n) })
    const files = memoryFileSystem({ [material(3)]: '' })
    const fs = {
      ...files,
      stat: async (path: string) => {
        // A file system that throws when it cannot look (`handleFs` answers null instead).
        if (path === material(2)) throw new DOMException('denied', 'NotAllowedError')
        const entry = await files.stat(path)
        // A document opened while the others are looked at.
        noteRecentDocument(ID, { kind: 'gui', path: HUD })
        return entry
      },
    }

    await pruneRecentDocuments(fs, ID)

    expect(paths()).toEqual([HUD, material(3), material(2)])
  })
})

describe('following the files', () => {
  it('follows a document renamed, and one whose folder moved', () => {
    noteRecentDocument(ID, { kind: 'material', path: material(1) })
    noteRecentDocument(ID, { kind: 'gui', path: HUD })

    followOpenDocuments([{ from: material(1), to: 'Materials/Brick.mtlx' }], null, [])
    followOpenDocuments([{ from: 'GUI', to: 'Interfaces' }], null, [])

    expect(paths()).toEqual(['Interfaces/Hud.ui.json', 'Materials/Brick.mtlx'])
  })

  it('lets a document gone to the trash, or gone for good, leave the list', () => {
    for (const n of [1, 2, 3]) noteRecentDocument(ID, { kind: 'material', path: material(n) })

    followOpenDocuments([{ from: material(1), to: '.trash/M1.mtlx' }], null, [])
    followOpenDocuments([{ from: material(2), to: '' }], null, [])

    expect(paths()).toEqual([material(3)])
  })
})

describe('editor.listRecentDocuments', () => {
  beforeAll(() => registerActions(EDITOR_ACTIONS))

  it('answers the project’s recent documents that stand, with their tab’s name, and leaves the list as it was', async () => {
    useProjectStore.setState({ fs: memoryFileSystem({ [HUD]: '' }) })
    noteRecentDocument(ID, { kind: 'material', path: material(1) })
    noteRecentDocument(ID, { kind: 'gui', path: HUD })

    const result = await runAction('editor.listRecentDocuments', {}, 'mcp')

    expect(result).toMatchObject({ ok: true, data: [{ kind: 'gui', path: HUD, title: 'Hud' }] })
    expect(paths()).toEqual([HUD, material(1)])
  })
})
