import { describe, expect, it } from 'vitest'
import { createActor, emptyLevel } from '@/model/factory'
import { LEVEL_VERSION, parseLevel, type Actor, type Level } from '@/model/level'
import { PAWNS_FOLDER, PawnFile } from '@/model/pawn'
import { PROJECT_FILE, Project } from '@/model/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { readJson } from '@/vfs/types'
import { settlePawns } from './pawnMigration'

const MAIN = 'Scenes/Main.scene.json'
const HOUSE = 'Scenes/House.scene.json'
const ARENA = 'Scenes/Arena.scene.json'

const project = (patch: Partial<Project> = {}): Project => ({
  format: 't3d-project',
  version: 1,
  id: 'p1',
  name: 'Town',
  description: '',
  startLevel: MAIN,
  created: 0,
  template: 'empty',
  ...patch,
})

/** A Player Start holding its pawn as scenes were laid: a body and an arm with its camera. */
function module(name: string, camera: [number, number, number]): Actor[] {
  const start = { ...createActor('playerStart'), id: `${name}-start`, name: 'Player_Module' }
  const body = { ...createActor('group'), id: `${name}-body`, name: 'Capsule', parentId: start.id }
  const arm = { ...createActor('group'), id: `${name}-arm`, name: 'SpringArm', parentId: start.id }
  const lens = {
    ...createActor('camera'),
    id: `${name}-camera`,
    parentId: arm.id,
    transform: { position: camera, rotation: [0, 0, 0], scale: [1, 1, 1] },
  }
  // `as`: built from `createActor`'s, each kind's shape kept.
  return [start, body, arm, lens] as Actor[]
}

const scene = (name: string, actors: Actor[], player: Level['settings']['player'] = {}) => {
  const level = emptyLevel(name)
  return JSON.stringify({ ...level, actors, settings: { ...level.settings, player } })
}

async function sceneIn(fs: ReturnType<typeof memoryFileSystem>, path: string): Promise<Level> {
  const read = parseLevel(await readJson(fs, path))
  if (!read.ok) throw new Error(read.error)
  return read.level
}

describe('settlePawns', () => {
  it('makes each start a mark, what it held one pawn file per pawn that differs', async () => {
    const fs = memoryFileSystem({
      [PROJECT_FILE]: JSON.stringify(project()),
      [MAIN]: scene('Main', module('main', [0, 1.6, 4])),
      // Laid alike: the same pawn, the house plays the game's.
      [HOUSE]: scene('House', module('house', [0, 1.6, 4])),
      // Another camera: a pawn of its own, which the arena names.
      [ARENA]: scene('Arena', module('arena', [0, 1.52, -0.3])),
    })
    const settled = await settlePawns(fs, PROJECT_FILE, project())

    expect(settled.game?.player?.pawn).toBe('Pawns/Player_Module.pawn.json')
    expect(Project.parse(await readJson(fs, PROJECT_FILE)).game).toEqual(settled.game)
    const pawn = PawnFile.parse(await readJson(fs, 'Pawns/Player_Module.pawn.json'))
    expect(pawn.actors.map(actor => actor.name)).toEqual([
      'Player_Module',
      'Capsule',
      'SpringArm',
      'Camera',
    ])
    expect(PawnFile.safeParse(await readJson(fs, 'Pawns/Player_Module 2.pawn.json')).success).toBe(
      true,
    )

    const main = await sceneIn(fs, MAIN)
    expect(main.version).toBe(LEVEL_VERSION)
    expect(main.actors.map(actor => actor.name)).toEqual(['PlayerStart'])
    expect(main.settings.player.pawn).toBeUndefined()
    expect((await sceneIn(fs, HOUSE)).settings.player.pawn).toBeUndefined()
    expect((await sceneIn(fs, ARENA)).settings.player.pawn).toBe('Pawns/Player_Module 2.pawn.json')
  })

  it('leaves a project whose starts hold nothing as it was, and runs once', async () => {
    const start = createActor('playerStart')
    const fs = memoryFileSystem({
      [PROJECT_FILE]: JSON.stringify(project()),
      [MAIN]: scene('Main', [start]),
    })
    expect(await settlePawns(fs, PROJECT_FILE, project())).toEqual(project())
    expect(await fs.stat(PAWNS_FOLDER)).not.toBeNull()
    expect((await sceneIn(fs, MAIN)).actors).toHaveLength(1)
  })

  it('leaves a scene driving a machine to the actor it names', async () => {
    const fs = memoryFileSystem({
      [PROJECT_FILE]: JSON.stringify(project()),
      [MAIN]: scene('Main', module('main', [0, 1.6, 4]), { mode: 'vehicle', pawn: 'Car' }),
    })
    const settled = await settlePawns(fs, PROJECT_FILE, project())
    expect(settled.game).toBeUndefined()
    expect((await sceneIn(fs, MAIN)).settings.player.pawn).toBe('Car')
  })
})
