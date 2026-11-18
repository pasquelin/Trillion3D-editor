import { describe, expect, it } from 'vitest'
import { createActor, emptyLevel } from '@/model/factory'
import { gameModeOf, type PlayedGameMode } from '@/model/gameMode'
import { parseLevel } from '@/model/level'
import { PROJECT_FILE, Project } from '@/model/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { clearLog, useLogStore } from '@/stores/editor'
import { readJson } from '@/vfs/types'
import { settleGameMode } from './gameModeMigration'
import { LEGACY_MOVES } from '@/model/levelUpgrade'
import { settleAvatars } from './avatarMigration'

const MAIN = 'Scenes/Main.scene.json'
const HOUSE = 'Scenes/House.scene.json'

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

/** A scene as the editor wrote one before game modes (version 1): its moves always written. */
const before = (name: string, player: Record<string, unknown>, gui?: string[]) => {
  const level = emptyLevel(name)
  return JSON.stringify({
    ...level,
    version: 1,
    settings: {
      ...level.settings,
      player: { walkSpeed: 6, jumpSpeed: 4.2, jumps: 1, ...player },
      ...(gui && { gui }),
    },
  })
}

/** What a game mode plays: a move it sets none of is the engine's own, which it was then. */
const playing = (mode: PlayedGameMode) => ({
  ...mode,
  player: {
    ...mode.player,
    character: { ...LEGACY_MOVES, ...mode.player.character },
  },
})

async function sceneIn(fs: ReturnType<typeof memoryFileSystem>, path: string) {
  const read = parseLevel(await readJson(fs, path))
  if (!read.ok) throw new Error(read.error)
  return read.level
}

describe('settleGameMode', () => {
  it("gives the project its start scene's game mode, and each scene only what differs", async () => {
    const trashed = before('Old', {})
    const fs = memoryFileSystem({
      [PROJECT_FILE]: JSON.stringify(project()),
      [MAIN]: before('Main', { mode: 'thirdPerson', walkSpeed: 8 }, ['GUI/HUD.ui.json']),
      [HOUSE]: before('House', { start: 'Door' }),
      '.trash/Old.scene.json': trashed,
    })
    const old = { main: await sceneIn(fs, MAIN), house: await sceneIn(fs, HOUSE) }
    const { project: settled, lifted } = await settleGameMode(fs, PROJECT_FILE, project())
    // Both written at this version from an earlier one: laid as before avatars still.
    expect([...lifted].sort()).toEqual([HOUSE, MAIN])

    expect(settled.game).toEqual({
      player: { mode: 'thirdPerson', character: { walkSpeed: 8 } },
      gui: ['GUI/HUD.ui.json'],
    })
    expect(Project.parse(await readJson(fs, PROJECT_FILE)).game).toEqual(settled.game)

    const main = await sceneIn(fs, MAIN)
    expect(main.settings.player).toEqual({})
    expect(main.settings.gui).toBeUndefined()
    // The house played first person, without the HUD: it still does.
    const house = await sceneIn(fs, HOUSE)
    expect(house.settings.player).toEqual({
      mode: 'firstPerson',
      character: { walkSpeed: 6 },
      start: 'Door',
    })
    expect(house.settings.gui).toEqual([])
    for (const [now, then] of [
      [main, old.main],
      [house, old.house],
    ])
      expect(playing(gameModeOf(settled.game, now.settings))).toEqual(
        playing(gameModeOf(undefined, then.settings)),
      )
    // The trash is left alone.
    expect(new TextDecoder().decode(await fs.read('.trash/Old.scene.json'))).toBe(trashed)
  })

  it('keeps every key it does not own, in the manifest and in the scenes', async () => {
    const level = JSON.parse(before('Main', { mode: 'thirdPerson' }))
    const fs = memoryFileSystem({
      [PROJECT_FILE]: JSON.stringify({ ...project(), future: 1 }),
      [MAIN]: JSON.stringify({ ...level, settings: { ...level.settings, futureSetting: 'kept' } }),
    })
    await settleGameMode(fs, PROJECT_FILE, project())
    expect(await readJson(fs, PROJECT_FILE)).toMatchObject({ future: 1 })
    expect(await readJson(fs, MAIN)).toMatchObject({ settings: { futureSetting: 'kept' } })
  })

  it('opens a folder that refuses a write as it stands, every scene playing as before', async () => {
    const files = memoryFileSystem({
      [PROJECT_FILE]: JSON.stringify(project()),
      [MAIN]: before('Main', { mode: 'thirdPerson' }, ['GUI/HUD.ui.json']),
      [HOUSE]: before('House', {}),
    })
    const refusing = {
      ...files,
      write: (path: string, data: Uint8Array | string) =>
        path === HOUSE ? Promise.reject(new Error('read-only')) : files.write(path, data),
    }
    const house = await sceneIn(files, HOUSE)
    const { project: settled } = await settleGameMode(refusing, PROJECT_FILE, project())
    expect(settled.game).toBeUndefined()
    expect(gameModeOf(settled.game, (await sceneIn(files, HOUSE)).settings)).toEqual(
      gameModeOf(undefined, house.settings),
    )
  })

  it('opens as it was given when the manifest cannot be read back', async () => {
    const files = memoryFileSystem({
      [PROJECT_FILE]: JSON.stringify(project()),
      [MAIN]: before('Main', { mode: 'thirdPerson' }),
    })
    const unreadable = {
      ...files,
      read: (path: string) =>
        path === PROJECT_FILE ? Promise.reject(new Error('locked')) : files.read(path),
    }
    const { project: settled } = await settleGameMode(unreadable, PROJECT_FILE, project())
    expect(settled).toEqual(project())
  })

  it('says the body settings a scene held that no part took, once it is written', async () => {
    // No capsule under its start takes its body's height.
    const files = memoryFileSystem({
      [PROJECT_FILE]: JSON.stringify(project()),
      [MAIN]: before('Main', { mode: 'thirdPerson', capsuleHeight: 2 }),
    })
    const refusing = {
      ...files,
      write: (path: string, data: Uint8Array | string) =>
        path === MAIN ? Promise.reject(new Error('read-only')) : files.write(path, data),
    }
    const said = () => useLogStore.getState().entries.map(entry => entry.text)
    clearLog()
    await settleGameMode(refusing, PROJECT_FILE, project())
    expect(said().join()).not.toContain('capsuleHeight')
    clearLog()
    const moded = await settleGameMode(files, PROJECT_FILE, project())
    expect(said()).toHaveLength(1)
    expect(said()[0]).toContain(MAIN)
    expect(said()[0]).toContain('capsuleHeight')
    // The avatars' settlement reads it at this version: nothing said twice.
    await settleAvatars(files, PROJECT_FILE, moded.project, moded.lifted)
    expect(said()).toHaveLength(1)
  })

  // Its steps speak the names a scene holds now: read under its old ones, the car would be lost,
  // and the arm's pitch, the scene written at this version, never upgraded again.
  it('upgrades a scene saved under earlier names as it reads it, nothing lost', async () => {
    const level = emptyLevel('Main')
    const car = { ...createActor('mesh'), id: 'car', name: 'Car' }
    const arm = { ...createActor('armCamera'), id: 'arm', kind: 'springArm', inheritPitch: false }
    const fs = memoryFileSystem({
      [PROJECT_FILE]: JSON.stringify(project()),
      [MAIN]: JSON.stringify({
        ...level,
        version: 3,
        settings: {
          ...level.settings,
          player: { mode: 'vehicle', pawn: 'Car', vehicle: { wheels: ['Wheel'], maxTorque: 900 } },
        },
        actors: [car, arm],
      }),
    })
    await settleGameMode(fs, PROJECT_FILE, project())

    const main = await sceneIn(fs, MAIN)
    expect(main.settings.player).toMatchObject({ mode: 'vehicle', avatar: 'Car' })
    const actor = (id: string) => main.actors.find(one => one.id === id)
    expect(actor('car')?.engine?.vehicle).toMatchObject({
      kind: 'car',
      wheels: ['Wheel'],
      maxTorque: 900,
    })
    expect(actor('arm')).toMatchObject({ kind: 'armCamera', character: { armInheritPitch: false } })
  })

  it('leaves a project that has its game mode as it is', async () => {
    const fs = memoryFileSystem({ [MAIN]: before('Main', { walkSpeed: 9 }) })
    const { project: settled } = await settleGameMode(fs, PROJECT_FILE, project({ game: {} }))
    expect(settled.game).toEqual({})
    expect((await sceneIn(fs, MAIN)).settings.player.character?.walkSpeed).toBe(9)
    expect(await fs.stat(PROJECT_FILE)).toBeNull()
  })

  it('takes the defaults, and leaves an unreadable scene untouched, when the start is missing', async () => {
    const fs = memoryFileSystem({
      [PROJECT_FILE]: JSON.stringify(project()),
      [HOUSE]: '{"settings": 3}',
    })
    const { project: settled } = await settleGameMode(fs, PROJECT_FILE, project())
    expect(settled.game).toEqual({})
    expect(new TextDecoder().decode(await fs.read(HOUSE))).toBe('{"settings": 3}')
  })
})
