import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { z } from 'zod'
import { registerActions, runAction } from '@/core/actions/registry'
import { DOCUMENT_KIND_SPECS } from '@/features/document/documentKinds'
import { createActor, emptyLevel } from '@/model/factory'
import type { Actor } from '@/model/level'
import { PawnFile, pawnFileOf, pawnText } from '@/model/pawn'
import { assetKindOf } from '@/model/project'
import {
  closeLevelDocuments,
  editLevel,
  isDocumentDirty,
  levelDocumentState,
  openLevel,
  pawnDocumentKey,
  SCENE_DOCUMENT,
  showLevelDocument,
  useLevelStore,
} from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { ok } from '@/testing/actions-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { readJson, type FileSystem } from '@/vfs/types'
import { PAWN_ACTIONS } from './actions'
import { pawnScenes } from './pawnScene'

const HERO = 'Pawns/Hero.pawn.json'

/** A character's pawn: its feet, and a capsule they carry. */
const root: Actor = { ...createActor('group', { name: 'Feet' }), id: 'feet' }
const body: Actor = { ...createActor('mesh'), id: 'body', parentId: 'feet' }

let fs: FileSystem

const pawnAt = async (path: string): Promise<PawnFile> => PawnFile.parse(await readJson(fs, path))
const documentOf = (path: string) => levelDocumentState(pawnDocumentKey(path))

beforeAll(() => registerActions(PAWN_ACTIONS))

beforeEach(() => {
  fs = memoryFileSystem({ [HERO]: pawnText(pawnFileOf('Hero', [root, body])) })
  useProjectStore.setState({ fs })
  closeLevelDocuments()
})

describe('a pawn file', () => {
  it('is a pawn, not game data', () => {
    expect(assetKindOf(HERO)).toBe('pawn')
    expect(assetKindOf('Data/Hero.json')).toBe('data')
  })

  it('opens as a level document of its own, on neutral ground, the scene edited meanwhile', async () => {
    openLevel('Scenes/Main.scene.json', emptyLevel('Main'))

    await pawnScenes.open(HERO)

    const level = documentOf(HERO)?.level
    expect(level?.name).toBe('Hero')
    expect(level?.actors).toEqual([root, body])
    expect(level?.settings.sky).toBe(false)
    expect(level?.editorCamera).toBeUndefined()
    expect(useLevelStore.getState().document).toBe(SCENE_DOCUMENT)
  })

  it('saves back what its tab edited, then holds nothing unsaved', async () => {
    await pawnScenes.open(HERO)
    showLevelDocument(pawnDocumentKey(HERO))
    editLevel('rename', level => ({
      ...level,
      actors: level.actors.map(actor => (actor.id === 'body' ? { ...actor, name: 'Hull' } : actor)),
    }))
    expect(DOCUMENT_KIND_SPECS.pawn.isDirty?.(HERO)).toBe(true)
    // What Play reads of it: its unsaved edits.
    expect(DOCUMENT_KIND_SPECS.pawn.read?.(HERO)).toMatchObject({
      actors: [{ id: 'feet' }, { id: 'body', name: 'Hull' }],
    })

    await ok('pawn.save', {})

    expect((await pawnAt(HERO)).actors.map(actor => actor.name)).toEqual(['Feet', 'Hull'])
    expect(isDocumentDirty(useLevelStore.getState(), pawnDocumentKey(HERO))).toBe(false)
  })

  it('refuses to open what is no pawn', async () => {
    expect((await runAction('pawn.open', { path: 'Data/Hero.json' })).ok).toBe(false)
  })
})

describe('pawn.create', () => {
  it('makes an empty pawn: a root carrying a capsule, a spring arm and its camera', async () => {
    const { path } = z.object({ path: z.string() }).parse(await ok('pawn.create', { name: 'Car' }))
    expect(path).toBe('Pawns/Car.pawn.json')

    const [made, capsule, arm, camera] = (await pawnAt('Pawns/Car.pawn.json')).actors
    expect(made).toMatchObject({ name: 'Car', kind: 'group', parentId: null })
    expect(capsule).toMatchObject({ name: 'Capsule', kind: 'bodyCapsule', parentId: made?.id })
    expect(arm).toMatchObject({
      name: 'SpringArm',
      kind: 'springArm',
      parentId: made?.id,
      transform: { position: [0, 1.6, 0] },
      character: { armLength: 4 },
    })
    // At the arm's socket: 4 m back, where the arm hangs it.
    expect(camera).toMatchObject({
      name: 'Camera',
      kind: 'camera',
      parentId: arm?.id,
      main: false,
      transform: { position: [0, 0, 0] },
    })
    expect(documentOf('Pawns/Car.pawn.json')?.level?.actors).toHaveLength(4)
  })

  it('makes one of an actor of the scene and what it carries, its root at the origin', async () => {
    const start: Actor = { ...createActor('group', { name: 'Driver' }), id: 'driver' }
    const seat: Actor = { ...createActor('mesh'), id: 'seat', parentId: 'driver' }
    const scene = emptyLevel('Main')
    openLevel('Scenes/Main.scene.json', {
      ...scene,
      actors: [
        { ...start, transform: { ...start.transform, position: [5, 0, 2] } },
        seat,
        { ...createActor('light'), id: 'sun' },
      ],
    })

    await ok('pawn.create', { name: 'Driver', from: 'driver' })

    const { actors } = await pawnAt('Pawns/Driver.pawn.json')
    expect(actors.map(actor => actor.id)).toEqual(['driver', 'seat'])
    expect(actors[0]).toMatchObject({ parentId: null, transform: { position: [0, 0, 0] } })
    // The scene is left as it was.
    expect(levelDocumentState(SCENE_DOCUMENT)?.level?.actors).toHaveLength(3)
  })

  it('refuses a name already taken, and an actor the scene lacks', async () => {
    expect((await runAction('pawn.create', { name: 'Hero' })).ok).toBe(false)
    expect((await pawnAt(HERO)).actors).toEqual([root, body])
    openLevel('Scenes/Main.scene.json', emptyLevel('Main'))
    expect((await runAction('pawn.create', { name: 'Ghost', from: 'nobody' })).ok).toBe(false)
  })
})
