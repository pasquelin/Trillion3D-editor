import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { z } from 'zod'
import { registerActions, runAction } from '@/core/actions/registry'
import { DOCUMENT_KIND_SPECS } from '@/features/document/documentKinds'
import { createActor, emptyLevel } from '@/model/factory'
import type { Actor } from '@/model/level'
import { AvatarFile, avatarFileOf, avatarText } from '@/model/avatar'
import { assetKindOf } from '@/model/project'
import {
  closeLevelDocuments,
  editLevel,
  isDocumentDirty,
  levelDocumentState,
  openLevel,
  avatarDocumentKey,
  SCENE_DOCUMENT,
  showLevelDocument,
  useLevelStore,
} from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { ok } from '@/testing/actions-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { readJson, type FileSystem } from '@/vfs/types'
import { AVATAR_ACTIONS } from './actions'
import { avatarScenes } from './avatarScene'

const HERO = 'Avatars/Hero.avatar.json'

/** A character's avatar: its feet, and a capsule they carry. */
const root: Actor = { ...createActor('group', { name: 'Feet' }), id: 'feet' }
const body: Actor = { ...createActor('mesh'), id: 'body', parentId: 'feet' }

let fs: FileSystem

const avatarAt = async (path: string): Promise<AvatarFile> =>
  AvatarFile.parse(await readJson(fs, path))
const documentOf = (path: string) => levelDocumentState(avatarDocumentKey(path))

beforeAll(() => registerActions(AVATAR_ACTIONS))

beforeEach(() => {
  fs = memoryFileSystem({ [HERO]: avatarText(avatarFileOf('Hero', [root, body])) })
  useProjectStore.setState({ fs })
  closeLevelDocuments()
})

describe('an avatar file', () => {
  it('is an avatar, not game data', () => {
    expect(assetKindOf(HERO)).toBe('avatar')
    expect(assetKindOf('Data/Hero.json')).toBe('data')
  })

  it('opens as a level document of its own, on neutral ground, the scene edited meanwhile', async () => {
    openLevel('Scenes/Main.scene.json', emptyLevel('Main'))

    await avatarScenes.open(HERO)

    const level = documentOf(HERO)?.level
    expect(level?.name).toBe('Hero')
    expect(level?.actors).toEqual([root, body])
    expect(level?.settings.sky).toBe(false)
    expect(level?.editorCamera).toBeUndefined()
    expect(useLevelStore.getState().document).toBe(SCENE_DOCUMENT)
  })

  it('saves back what its tab edited, then holds nothing unsaved', async () => {
    await avatarScenes.open(HERO)
    showLevelDocument(avatarDocumentKey(HERO))
    editLevel('rename', level => ({
      ...level,
      actors: level.actors.map(actor => (actor.id === 'body' ? { ...actor, name: 'Hull' } : actor)),
    }))
    expect(DOCUMENT_KIND_SPECS.avatar.dirty?.is(HERO)).toBe(true)
    // What Play reads of it: its unsaved edits.
    expect(DOCUMENT_KIND_SPECS.avatar.read?.(HERO)).toMatchObject({
      actors: [{ id: 'feet' }, { id: 'body', name: 'Hull' }],
    })

    await ok('avatar.save', {})

    expect((await avatarAt(HERO)).actors.map(actor => actor.name)).toEqual(['Feet', 'Hull'])
    expect(isDocumentDirty(useLevelStore.getState(), avatarDocumentKey(HERO))).toBe(false)
  })

  it('refuses to open what is no avatar', async () => {
    expect((await runAction('avatar.open', { path: 'Data/Hero.json' })).ok).toBe(false)
  })
})

describe('avatar.create', () => {
  it('makes an empty avatar: a root carrying a capsule, an arm camera and its camera', async () => {
    const { path } = z
      .object({ path: z.string() })
      .parse(await ok('avatar.create', { name: 'Car' }))
    expect(path).toBe('Avatars/Car.avatar.json')

    const [made, capsule, arm, camera] = (await avatarAt('Avatars/Car.avatar.json')).actors
    expect(made).toMatchObject({ name: 'Car', kind: 'group', parentId: null })
    expect(capsule).toMatchObject({ name: 'Capsule', kind: 'bodyCapsule', parentId: made?.id })
    expect(arm).toMatchObject({
      name: 'ArmCamera',
      kind: 'armCamera',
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
    expect(documentOf('Avatars/Car.avatar.json')?.level?.actors).toHaveLength(4)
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

    await ok('avatar.create', { name: 'Driver', from: 'driver' })

    const { actors } = await avatarAt('Avatars/Driver.avatar.json')
    expect(actors.map(actor => actor.id)).toEqual(['driver', 'seat'])
    expect(actors[0]).toMatchObject({ parentId: null, transform: { position: [0, 0, 0] } })
    // The scene is left as it was.
    expect(levelDocumentState(SCENE_DOCUMENT)?.level?.actors).toHaveLength(3)
  })

  it('refuses a name already taken, and an actor the scene lacks', async () => {
    expect((await runAction('avatar.create', { name: 'Hero' })).ok).toBe(false)
    expect((await avatarAt(HERO)).actors).toEqual([root, body])
    openLevel('Scenes/Main.scene.json', emptyLevel('Main'))
    expect((await runAction('avatar.create', { name: 'Ghost', from: 'nobody' })).ok).toBe(false)
  })
})
