import { describe, expect, it } from 'vitest'
import { createActor } from '@/model/factory'
import { PawnFile } from '@/model/pawn'
import { PROJECT_FILE, Project } from '@/model/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { clearLog, useLogStore } from '@/stores/editor'
import { readJson } from '@/vfs/types'
import { settleParts } from './partsMigration'

const PAWN = 'Pawns/Hero.pawn.json'

const project = (game: Project['game']): Project => ({
  format: 't3d-project',
  version: 1,
  id: 'p1',
  name: 'Town',
  description: '',
  startLevel: 'Scenes/Main.scene.json',
  created: 0,
  template: 'empty',
  game,
})

/** A pawn file of version 1: its capsule and arm plain groups. */
const oldPawn = () => {
  const root = { ...createActor('group', { name: 'Hero' }), id: 'root' }
  const capsule = { ...createActor('group', { name: 'Capsule' }), id: 'cap', parentId: 'root' }
  const model = { ...createActor('model'), id: 'body', parentId: 'cap' }
  const arm = { ...createActor('group', { name: 'SpringArm' }), id: 'arm', parentId: 'root' }
  const camera = {
    ...createActor('camera'),
    id: 'cam',
    parentId: 'arm',
    transform: { position: [0, 1.6, 4], rotation: [0, 0, 0], scale: [1, 1, 1] },
  }
  return JSON.stringify({
    format: 'trillion3d-pawn',
    version: 1,
    name: 'Hero',
    actors: [root, capsule, model, arm, camera],
  })
}

describe('settleParts', () => {
  it('moves the game mode’s arm and body settings onto the pawn’s parts', async () => {
    const game = {
      player: { pawn: PAWN, character: { armLagSpeed: 12, capsuleHeight: 2, walkSpeed: 5 } },
    }
    const fs = memoryFileSystem({
      [PROJECT_FILE]: JSON.stringify(project(game)),
      [PAWN]: oldPawn(),
    })
    const settled = await settleParts(fs, PROJECT_FILE, project(game))
    expect(settled.game?.player?.character).toEqual({ walkSpeed: 5 })
    const filed = Project.parse(await readJson(fs, PROJECT_FILE))
    expect(filed.game?.player?.character).toEqual({ walkSpeed: 5 })
    const pawn = PawnFile.parse(await readJson(fs, PAWN))
    expect(pawn.version).toBe(2)
    const arm = pawn.actors.find(actor => actor.kind === 'springArm')
    expect(arm?.kind === 'springArm' && arm.character?.armLagSpeed).toBe(12)
    const body = pawn.actors.find(actor => actor.kind === 'bodyCapsule')
    expect(body?.kind === 'bodyCapsule' && body.character).toEqual({ capsuleHeight: 2 })
  })

  it('drops them from a game mode with no pawn to take them, the rest kept', async () => {
    const game = { player: { character: { armCollision: false, jumpSpeed: 3 } } }
    const fs = memoryFileSystem({ [PROJECT_FILE]: JSON.stringify(project(game)) })
    const settled = await settleParts(fs, PROJECT_FILE, project(game))
    expect(settled.game?.player?.character).toEqual({ jumpSpeed: 3 })
  })

  it('leaves the game mode as it is while its pawn file cannot be read, and says so', async () => {
    const game = { player: { pawn: PAWN, character: { armLagSpeed: 12, walkSpeed: 5 } } }
    // None, one that is no JSON, one that is no pawn.
    const pawns: Record<string, string>[] = [
      {},
      { [PAWN]: '{ not json' },
      { [PAWN]: '{"format":"other"}' },
    ]
    for (const pawn of pawns) {
      clearLog()
      const fs = memoryFileSystem({ [PROJECT_FILE]: JSON.stringify(project(game)), ...pawn })
      const settled = await settleParts(fs, PROJECT_FILE, project(game))
      expect(settled.game).toEqual(game)
      expect(Project.parse(await readJson(fs, PROJECT_FILE)).game).toEqual(game)
      expect(useLogStore.getState().entries[0]?.level).toBe('warn')
    }
  })

  it('drops only what no part of the pawn takes, and says which', async () => {
    const root = { ...createActor('group', { name: 'Hero' }), id: 'root' }
    const capsule = { ...createActor('group'), kind: 'bodyCapsule', id: 'cap', parentId: 'root' }
    const pawn = { format: 'trillion3d-pawn', version: 2, name: 'Hero', actors: [root, capsule] }
    const game = { player: { pawn: PAWN, character: { armLagSpeed: 12, capsuleRadius: 0.4 } } }
    clearLog()
    const fs = memoryFileSystem({
      [PROJECT_FILE]: JSON.stringify(project(game)),
      [PAWN]: JSON.stringify(pawn),
    })
    const settled = await settleParts(fs, PROJECT_FILE, project(game))
    expect(settled.game?.player?.character).toBeUndefined()
    const body = PawnFile.parse(await readJson(fs, PAWN)).actors[1]
    expect(body?.kind === 'bodyCapsule' && body.character).toEqual({ capsuleRadius: 0.4 })
    expect(useLogStore.getState().entries[0]?.text).toContain('armLagSpeed')
    expect(useLogStore.getState().entries[0]?.text).not.toContain('capsuleRadius')
  })

  it('leaves a game mode holding none as it is', async () => {
    const game = { player: { character: { jumpSpeed: 3 } } }
    const fs = memoryFileSystem({ [PROJECT_FILE]: JSON.stringify(project(game)) })
    const before = project(game)
    expect(await settleParts(fs, PROJECT_FILE, before)).toBe(before)
  })
})
