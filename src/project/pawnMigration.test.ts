import { describe, expect, it } from 'vitest'
import { ROLE_MARKER } from '@shared/domain/folderRole'
import { ROLE_CACHE_FILE } from '@shared/domain/project'
import { createActor, emptyLevel } from '@/model/factory'
import { LEVEL_VERSION, parseLevel, type Actor, type Level } from '@/model/level'
import { PAWNS_FOLDER, PawnFile } from '@/model/pawn'
import { PROJECT_FILE, Project } from '@/model/project'
import { clearLog, useLogStore } from '@/stores/editor'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { readJson, writeJson } from '@/vfs/types'
import { isRecord } from '@shared/guards'
import { worldTransformOf } from '@/model/playerGround'
import { resolveRoleFolders } from './folderRoles'
import { settleGameMode } from './gameModeMigration'
import { settlePawns } from './pawnMigration'
import { settleRoleFolders } from './roleMigration'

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
  const lens: Actor = {
    ...createActor('camera'),
    id: `${name}-camera`,
    parentId: arm.id,
    transform: { position: camera, rotation: [0, 0, 0], scale: [1, 1, 1] },
  }
  return [start, body, arm, lens]
}

/** A scene as written before pawns (version 2), holding `actors`, its player `player`. */
const scene = (name: string, actors: Actor[], player: Record<string, unknown> = {}) => {
  const level = emptyLevel(name)
  return JSON.stringify({ ...level, version: 2, actors, settings: { ...level.settings, player } })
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

  it('leaves a project whose starts hold nothing as it was, its scenes at this version', async () => {
    const start = createActor('playerStart')
    const fs = memoryFileSystem({
      [PROJECT_FILE]: JSON.stringify(project()),
      [MAIN]: scene('Main', [start]),
    })
    expect(await settlePawns(fs, PROJECT_FILE, project())).toEqual(project())
    expect(await fs.stat(PAWNS_FOLDER)).toBeNull()
    const main = await readJson(fs, MAIN)
    expect(isRecord(main) && main.version).toBe(LEVEL_VERSION)
    expect((await sceneIn(fs, MAIN)).actors).toHaveLength(1)
  })

  it('never splits a scene of this version: a start filled since, or the Pawns folder gone', async () => {
    const fs = memoryFileSystem({
      [PROJECT_FILE]: JSON.stringify(project()),
      [MAIN]: scene('Main', module('main', [0, 1.6, 4])),
    })
    const settled = await settlePawns(fs, PROJECT_FILE, project())
    await fs.remove(PAWNS_FOLDER)
    // A start the author fills in this version is the author's.
    const main = await sceneIn(fs, MAIN)
    const prop = { ...createActor('group'), id: 'prop', parentId: main.actors[0]?.id ?? null }
    await writeJson(fs, MAIN, { ...main, actors: [...main.actors, prop] })
    expect(await settlePawns(fs, PROJECT_FILE, settled)).toBe(settled)
    expect(await fs.stat(PAWNS_FOLDER)).toBeNull()
    expect((await sceneIn(fs, MAIN)).actors).toHaveLength(2)
  })

  it('finishes at the next opening a settlement stopped half way, its pawn files kept', async () => {
    const files = memoryFileSystem({
      [PROJECT_FILE]: JSON.stringify(project()),
      [MAIN]: scene('Main', module('main', [0, 1.6, 4])),
      [ARENA]: scene('Arena', module('arena', [0, 1.52, -0.3])),
    })
    const refusing = {
      ...files,
      write: async (path: string, data: Uint8Array | string) => {
        if (path === ARENA) throw new Error('the disk is full')
        await files.write(path, data)
      },
    }
    const stopped = await settlePawns(refusing, PROJECT_FILE, project())
    expect(stopped.game?.player?.pawn).toBe('Pawns/Player_Module.pawn.json')
    const arena = await readJson(files, ARENA)
    expect(isRecord(arena) && arena.version).toBe(2)

    const settled = await settlePawns(files, PROJECT_FILE, stopped)
    expect(settled.game).toEqual(stopped.game)
    // The arena's pawn is the one written the first time, under the name it took then.
    expect((await sceneIn(files, ARENA)).settings.player.pawn).toBe(
      'Pawns/Player_Module 2.pawn.json',
    )
    expect(await files.stat('Pawns/Player_Module 3.pawn.json')).toBeNull()
  })

  it('gives the game the start scene’s pawn only: another scene’s is its own', async () => {
    const fs = memoryFileSystem({
      [PROJECT_FILE]: JSON.stringify(project()),
      [MAIN]: scene('Main', [createActor('playerStart')]),
      [ARENA]: scene('Arena', module('arena', [0, 1.6, 4])),
    })
    const settled = await settlePawns(fs, PROJECT_FILE, project())
    expect(settled.game).toBeUndefined()
    expect((await sceneIn(fs, ARENA)).settings.player.pawn).toBe('Pawns/Player_Module.pawn.json')
  })

  it('reads a scene that names no mode in the mode its project plays', async () => {
    // Through the eyes, the camera stays where it was put, its numbers never read.
    const game: Project['game'] = { player: { mode: 'firstPerson' } }
    const fs = memoryFileSystem({
      [PROJECT_FILE]: JSON.stringify(project({ game })),
      [MAIN]: scene('Main', module('main', [0, 1.52, -0.3]), {
        camera: { distance: 4, height: 1.6 },
      }),
    })
    await settlePawns(fs, PROJECT_FILE, project({ game }))
    const pawn = PawnFile.parse(await readJson(fs, 'Pawns/Player_Module.pawn.json'))
    const lens = pawn.actors.find(actor => actor.kind === 'camera')
    const level = { ...emptyLevel('Pawn'), actors: pawn.actors }
    expect(lens && worldTransformOf(level, lens).position).toEqual([0, 1.52, -0.3])
  })

  it('splits the start of a project of before game modes, once its game mode is settled', async () => {
    const level = emptyLevel('Main')
    const fs = memoryFileSystem({
      [PROJECT_FILE]: JSON.stringify(project()),
      // Written before game modes (version 1): the start holds its body and its camera.
      [MAIN]: JSON.stringify({ ...level, version: 1, actors: module('main', [0, 1.52, -0.3]) }),
    })
    const moded = await settleGameMode(fs, PROJECT_FILE, project())
    const settled = await settlePawns(fs, PROJECT_FILE, moded.project, moded.lifted)
    expect(settled.game?.player?.pawn).toBe('Pawns/Player_Module.pawn.json')
    expect(PawnFile.safeParse(await readJson(fs, 'Pawns/Player_Module.pawn.json')).success).toBe(
      true,
    )
    expect((await sceneIn(fs, MAIN)).actors.map(actor => actor.name)).toEqual(['PlayerStart'])
  })

  it('writes its pawns into the pawns’ folder, wherever its marker stands', async () => {
    const fs = memoryFileSystem({
      [PROJECT_FILE]: JSON.stringify(project()),
      [`Characters/${ROLE_MARKER}`]: 'pawns\n',
      [MAIN]: scene('Main', module('main', [0, 1.6, 4])),
    })
    const settled = await settlePawns(fs, PROJECT_FILE, project())
    expect(settled.game?.player?.pawn).toBe('Characters/Player_Module.pawn.json')
    expect(await fs.stat(PAWNS_FOLDER)).toBeNull()
  })

  // The opening settles the roles first, which remembers the pawns' folder as absent.
  it('records the pawns’ folder it lays, so the next opening finds it without a walk', async () => {
    const fs = memoryFileSystem({
      [PROJECT_FILE]: JSON.stringify(project()),
      [MAIN]: scene('Main', module('main', [0, 1.6, 4])),
    })
    await settleRoleFolders(fs)
    await settlePawns(fs, PROJECT_FILE, project())
    const { roles, walked } = await resolveRoleFolders(fs)
    expect(roles.pawns).toBe(PAWNS_FOLDER)
    expect(walked).toBe(false)
  })

  // The roles resolved by a walk are not written by a read and written again by laying the folder.
  it('writes the roles’ cache once when it lays the pawns’ folder', async () => {
    const files = memoryFileSystem({
      [PROJECT_FILE]: JSON.stringify(project()),
      [MAIN]: scene('Main', module('main', [0, 1.6, 4])),
    })
    const cacheWrites: string[] = []
    const counting = {
      ...files,
      write: async (path: string, data: Uint8Array | string) => {
        if (path === ROLE_CACHE_FILE) cacheWrites.push(path)
        await files.write(path, data)
      },
    }

    await settlePawns(counting, PROJECT_FILE, project())

    expect(cacheWrites).toHaveLength(1)
  })

  it('lays no pawns’ folder when every pawn its starts hold is a file already', async () => {
    const files = memoryFileSystem({
      [PROJECT_FILE]: JSON.stringify(project()),
      [MAIN]: scene('Main', module('main', [0, 1.6, 4])),
    })
    const refusing = {
      ...files,
      write: async (path: string, data: Uint8Array | string) => {
        if (path === MAIN) throw new Error('the disk is full')
        await files.write(path, data)
      },
    }
    // Stopped once its pawn was written, which the author then filed elsewhere.
    await settlePawns(refusing, PROJECT_FILE, project())
    const moved = 'Characters/Player_Module.pawn.json'
    await files.write(moved, await files.read('Pawns/Player_Module.pawn.json'))
    await files.remove(PAWNS_FOLDER)

    await settlePawns(files, PROJECT_FILE, project())
    expect(await files.stat(PAWNS_FOLDER)).toBeNull()
    expect(Project.parse(await readJson(files, PROJECT_FILE)).game?.player?.pawn).toBe(moved)
  })

  it('says the arm settings a scene held that no part took once the scene is written', async () => {
    const start = createActor('playerStart')
    const files = memoryFileSystem({
      [PROJECT_FILE]: JSON.stringify(project()),
      // Its camera right under the start: no spring arm takes its lag.
      [MAIN]: scene('Main', [start, { ...createActor('camera'), parentId: start.id }], {
        mode: 'thirdPerson',
        camera: { distance: 4, height: 1.6, lag: 0.1 },
      }),
    })
    const refusing = {
      ...files,
      write: async (path: string, data: Uint8Array | string) => {
        if (path === MAIN) throw new Error('the disk is full')
        await files.write(path, data)
      },
    }
    clearLog()
    await settlePawns(refusing, PROJECT_FILE, project())
    // Its file still holds them: only the stop is said, the next opening says the rest.
    expect(
      useLogStore
        .getState()
        .entries.map(entry => entry.text)
        .join(),
    ).not.toContain('armLagSpeed')
    clearLog()
    await settlePawns(files, PROJECT_FILE, project())
    const said = useLogStore.getState().entries
    expect(said).toHaveLength(1)
    expect(said[0]?.text).toContain(MAIN)
    expect(said[0]?.text).toContain('armLagSpeed')
    clearLog()
    await settlePawns(files, PROJECT_FILE, project())
    expect(useLogStore.getState().entries).toHaveLength(0)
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
