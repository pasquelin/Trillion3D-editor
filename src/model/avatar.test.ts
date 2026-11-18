import { describe, expect, it } from 'vitest'
import { documentOfText } from '@/runtime/assetRead'
import { createActor, emptyLevel } from './factory'
import type { Actor, Component } from './level'
import {
  AVATAR_FORMAT,
  AVATAR_VERSION,
  AvatarFile,
  avatarRootOf,
  isAvatarPath,
  readAvatar,
  spawnedAvatarOf,
  splitStart,
  withAvatarAt,
} from './avatar'

describe('an avatar', () => {
  const start = { ...createActor('playerStart'), id: 'start', name: 'Player_Module' }
  const capsule = { ...createActor('group'), id: 'capsule', name: 'Capsule', parentId: 'start' }
  const camera = { ...createActor('camera'), id: 'camera', parentId: 'capsule' }

  it('is split off the start that held it: the start a mark, its scripts the avatar root’s', () => {
    if (start.kind !== 'playerStart') throw new Error('a start')
    const script: Component = { id: 'c', type: 'script', enabled: true, props: {} }
    const scripted = { ...start, components: [script] }
    const { mark, avatar } = splitStart(scripted, [capsule, camera], 'Player')
    expect(mark).toMatchObject({ id: 'start', name: 'PlayerStart', components: [] })
    const root = avatarRootOf(avatar.actors)
    expect(root).toMatchObject({ kind: 'group', name: 'Player_Module', parentId: null })
    expect(root?.components).toHaveLength(1)
    expect(avatar.actors.find(actor => actor.id === 'capsule')?.parentId).toBe(root?.id)
  })

  it('is spawned under the start it begins at, its ids its own there', () => {
    if (start.kind !== 'playerStart') throw new Error('a start')
    const { mark, avatar } = splitStart(start, [capsule, camera], 'Player')
    const actors: Actor[] = [mark]
    const level = { ...emptyLevel('Main'), actors }
    const played = withAvatarAt(level, avatar, 'start')
    const root = spawnedAvatarOf(played, 'start')
    expect(root?.parentId).toBe('start')
    expect(played.actors.find(actor => actor.name === 'Capsule')?.parentId).toBe(root?.id)
    expect(new Set(played.actors.map(actor => actor.id)).size).toBe(played.actors.length)
  })
})

describe('an avatar file written before the engine had its arm’s lag switch', () => {
  // Its arm lagged at any speed over 0: read now, its lag is turned on, as it played.
  it('keeps its arm lagging', () => {
    const root = { ...createActor('group'), id: 'root' }
    const arm = {
      ...createActor('armCamera'),
      id: 'arm',
      parentId: 'root',
      character: { armLagSpeed: 12.5 },
      inheritPitch: false,
    }
    const avatar = AvatarFile.parse({
      format: AVATAR_FORMAT,
      version: 2,
      name: 'Hero',
      actors: [root, arm],
    })
    expect(avatar.version).toBe(AVATAR_VERSION)
    expect(avatar.actors[1]).toHaveProperty('character', {
      armLagSpeed: 12.5,
      armLag: true,
      armInheritPitch: false,
    })
  })
})

describe('an avatar file saved before the avatars took their name', () => {
  // A scene or a project names it by its path, which keeps the name it was saved under.
  it('is an avatar under its earlier name', () => {
    expect(isAvatarPath('Pawns/Hero.pawn.json')).toBe(true)
    expect(isAvatarPath('Avatars/Hero.avatar.json')).toBe(true)
    expect(isAvatarPath('Scenes/Main.scene.json')).toBe(false)
  })

  // Read as an exported game reads it (`assets.read`): its words renamed as its file is read.
  it('is read whole, its format and its arm camera under their new names', async () => {
    const root = { ...createActor('group'), id: 'root' }
    const arm = { ...createActor('armCamera'), id: 'arm', parentId: 'root', kind: 'springArm' }
    const saved = {
      format: 'trillion3d-pawn',
      version: AVATAR_VERSION,
      name: 'Hero',
      actors: [root, arm],
    }
    const avatar = await readAvatar(
      async path => documentOfText(JSON.stringify(saved), path),
      'Pawns/Hero.pawn.json',
    )
    expect(avatar?.format).toBe(AVATAR_FORMAT)
    expect(avatar?.actors.map(actor => actor.kind)).toEqual(['group', 'armCamera'])
  })
})
