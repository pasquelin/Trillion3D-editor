import { describe, expect, it } from 'vitest'
import { createActor, emptyLevel } from '@/model/factory'
import { PAWN_VERSION, PawnFile } from '@/model/pawn'
import { PROJECT_FILE, Project } from '@/model/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { clearLog, useLogStore } from '@/stores/editor'
import { readJson } from '@/vfs/types'
import { settleParts } from './partsMigration'
import { settlePawns } from './pawnMigration'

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
    expect(pawn.version).toBe(PAWN_VERSION)
    // Its lag as the game mode played it: on at any speed over 0, the engine's `armLag` now.
    const arm = pawn.actors.find(actor => actor.kind === 'springArm')
    expect(arm).toMatchObject({ character: { armLag: true, armLagSpeed: 12 } })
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
    // One that is no JSON, one that is no pawn.
    for (const text of ['{ not json', '{"format":"other"}']) {
      clearLog()
      const fs = memoryFileSystem({ [PROJECT_FILE]: JSON.stringify(project(game)), [PAWN]: text })
      const settled = await settleParts(fs, PROJECT_FILE, project(game))
      expect(settled.game).toEqual(game)
      expect(Project.parse(await readJson(fs, PROJECT_FILE)).game).toEqual(game)
      expect(useLogStore.getState().entries[0]?.level).toBe('warn')
      expect(useLogStore.getState().entries[0]?.text).toContain(`${PAWN} cannot be read`)
    }
  })

  it('drops them once when its pawn file is gone, which no opening brings back, naming it', async () => {
    const game = { player: { pawn: PAWN, character: { armLagSpeed: 12, walkSpeed: 5 } } }
    clearLog()
    const fs = memoryFileSystem({ [PROJECT_FILE]: JSON.stringify(project(game)) })
    const settled = await settleParts(fs, PROJECT_FILE, project(game))
    expect(settled.game?.player).toEqual({ pawn: PAWN, character: { walkSpeed: 5 } })
    expect(Project.parse(await readJson(fs, PROJECT_FILE)).game).toEqual(settled.game)
    // Once, naming the pawn missing.
    const said = useLogStore.getState().entries.map(entry => entry.text)
    expect(said).toHaveLength(1)
    expect(said[0]).toContain('armLagSpeed')
    expect(said[0]).toContain(PAWN)
    expect(await settleParts(fs, PROJECT_FILE, settled)).toBe(settled)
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

  it('gives them to every pawn a scene plays: the game’s, and a scene’s own', async () => {
    const OTHER = 'Pawns/Other.pawn.json'
    const root = { ...createActor('group', { name: 'Hero' }), id: 'root' }
    const capsule = { ...createActor('bodyCapsule'), id: 'cap', parentId: 'root' }
    const arm = { ...createActor('springArm'), id: 'arm', parentId: 'root' }
    const pawnOf = (name: string, actors: unknown[]) =>
      JSON.stringify({ format: 'trillion3d-pawn', version: 2, name, actors })
    const arena = emptyLevel('Arena')
    const game = {
      player: { pawn: PAWN, character: { armLagSpeed: 12, capsuleHeight: 2, walkSpeed: 5 } },
    }
    clearLog()
    const fs = memoryFileSystem({
      [PROJECT_FILE]: JSON.stringify(project(game)),
      // The game's holds a capsule alone; the arena's an arm and a capsule.
      [PAWN]: pawnOf('Hero', [root, capsule]),
      [OTHER]: pawnOf('Other', [root, capsule, arm]),
      'Scenes/Arena.scene.json': JSON.stringify({
        ...arena,
        settings: { ...arena.settings, player: { pawn: OTHER } },
      }),
    })
    const settled = await settleParts(fs, PROJECT_FILE, project(game))
    expect(settled.game?.player?.character).toEqual({ walkSpeed: 5 })
    const fieldsOf = async (path: string) =>
      PawnFile.parse(await readJson(fs, path)).actors.map(actor =>
        actor.kind === 'springArm' || actor.kind === 'bodyCapsule' ? actor.character : null,
      )
    expect(await fieldsOf(PAWN)).toEqual([null, { capsuleHeight: 2 }])
    expect(await fieldsOf(OTHER)).toEqual([
      null,
      { capsuleHeight: 2 },
      expect.objectContaining({ armLagSpeed: 12 }),
    ])
    // The arena's arm takes what the game's pawn could not: nothing dropped.
    expect(useLogStore.getState().entries).toHaveLength(0)
  })

  // A forgotten scene's broken pawn would otherwise stop the settlement at every opening.
  it('settles past a pawn a scene names that cannot be read, which takes nothing, said', async () => {
    const OTHER = 'Pawns/Other.pawn.json'
    const arena = emptyLevel('Arena')
    const game = { player: { pawn: PAWN, character: { armLagSpeed: 12, walkSpeed: 5 } } }
    clearLog()
    const fs = memoryFileSystem({
      [PROJECT_FILE]: JSON.stringify(project(game)),
      [PAWN]: oldPawn(),
      [OTHER]: '{ not json',
      'Scenes/Arena.scene.json': JSON.stringify({
        ...arena,
        settings: { ...arena.settings, player: { pawn: OTHER } },
      }),
    })
    const settled = await settleParts(fs, PROJECT_FILE, project(game))
    expect(settled.game?.player?.character).toEqual({ walkSpeed: 5 })
    const arm = PawnFile.parse(await readJson(fs, PAWN)).actors.find(
      actor => actor.kind === 'springArm',
    )
    expect(arm?.kind === 'springArm' && arm.character?.armLagSpeed).toBe(12)
    expect(await fs.read(OTHER)).toEqual(new TextEncoder().encode('{ not json'))
    expect(useLogStore.getState().entries).toHaveLength(1)
    expect(useLogStore.getState().entries[0]?.text).toContain(OTHER)
    expect(useLogStore.getState().entries[0]?.text).toContain('armLagSpeed')
  })

  it('gives them to the pawns a project of before pawns had its scenes hold', async () => {
    // Its game mode settled already; the start scene's start holds nothing, the arena's a
    // player module: the arena names that pawn for itself, the game has none.
    const start = { ...createActor('playerStart'), id: 'start', name: 'Player_Module' }
    const body = { ...createActor('group', { name: 'Capsule' }), id: 'cap', parentId: 'start' }
    const look = { ...createActor('model'), id: 'look', parentId: 'cap' }
    const arm = { ...createActor('group', { name: 'SpringArm' }), id: 'arm', parentId: 'start' }
    const lens = { ...createActor('camera'), id: 'lens', parentId: 'arm' }
    const old = (name: string, actors: unknown[]) => {
      const level = emptyLevel(name)
      return JSON.stringify({ ...level, version: 2, actors })
    }
    const game = { player: { character: { capsuleHeight: 1.8, armLagSpeed: 12 } } }
    clearLog()
    const fs = memoryFileSystem({
      [PROJECT_FILE]: JSON.stringify(project(game)),
      'Scenes/Main.scene.json': old('Main', [{ ...start, id: 'main' }]),
      'Scenes/Arena.scene.json': old('Arena', [start, body, look, arm, lens]),
    })
    const pawned = await settlePawns(fs, PROJECT_FILE, project(game))
    expect(pawned.game?.player?.pawn).toBeUndefined()
    const settled = await settleParts(fs, PROJECT_FILE, pawned)
    expect(settled.game?.player?.character).toBeUndefined()
    const pawn = PawnFile.parse(await readJson(fs, 'Pawns/Player_Module.pawn.json'))
    const part = (kind: string) => pawn.actors.find(actor => actor.kind === kind)
    expect(part('bodyCapsule')).toMatchObject({ character: { capsuleHeight: 1.8 } })
    expect(part('springArm')).toMatchObject({ character: { armLagSpeed: 12 } })
    expect(useLogStore.getState().entries).toHaveLength(0)
  })

  it('leaves a game mode holding none as it is', async () => {
    const game = { player: { character: { jumpSpeed: 3 } } }
    const fs = memoryFileSystem({ [PROJECT_FILE]: JSON.stringify(project(game)) })
    const before = project(game)
    expect(await settleParts(fs, PROJECT_FILE, before)).toBe(before)
  })
})
