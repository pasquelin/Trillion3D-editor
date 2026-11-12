import type { World } from 'trillion3d'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import schemaText from '../../../public/engine/schema.json?raw'
import { registerActions, runAction } from '@/core/actions/registry'
import { noteEngineSettings } from '@/engine/engineSettings'
import { emptyLevel } from '@/model/factory'
import { Project } from '@/model/project'
import { gameSettings } from '@/runtime/gameSettings'
import { openLevel, useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { ENGINE_ACTIONS } from './actions'

/**
 * Gravity has one home, the level's World Settings (`level.updateSettings { gravity }`), as in AI
 * Desktop Studio's scene: the engine's physics world options take the rest of the physics, never a
 * second gravity a game would not play with.
 */

const PROJECT = Project.parse({
  format: 't3d-project',
  version: 1,
  id: 'gravity',
  name: 'Gravity',
  description: '',
  startLevel: 'Scenes/Main.scene.json',
  created: 1,
  template: 'blank',
})

beforeAll(() => {
  registerActions(ENGINE_ACTIONS)
  vi.stubGlobal('fetch', () => Promise.resolve(new Response(schemaText)))
})

beforeEach(() => {
  useProjectStore.setState({ project: PROJECT, fs: memoryFileSystem() })
  openLevel('Scenes/Main.scene.json', emptyLevel('Main'))
})

const physicsOfLevel = () => useLevelStore.getState().level?.settings.engine?.physics ?? {}

describe("the physics world's options", () => {
  it("refuse a gravity, and name the level's World Settings that hold it", async () => {
    const result = await runAction('engine.setPhysicsWorld', {
      scope: 'level',
      values: { gravity: { x: 0, y: -3, z: 0 }, simulationRange: 80 },
    })

    expect(result.ok).toBe(false)
    expect(result.ok ? '' : result.error).toMatch(/level\.updateSettings/)
    expect(physicsOfLevel()).toEqual({})
  })

  it('take away a gravity stored before, and set the rest', async () => {
    useLevelStore.setState(state => ({
      level: state.level && {
        ...state.level,
        settings: { ...state.level.settings, engine: { physics: { gravity: 'moon' } } },
      },
    }))

    const result = await runAction('engine.setPhysicsWorld', {
      scope: 'level',
      values: { gravity: null, simulationRange: 80 },
    })

    expect(result.ok).toBe(true)
    expect(physicsOfLevel()).toEqual({ simulationRange: 80 })
  })

  it('refuse a budget the engine bounds otherwise, whole', async () => {
    const result = await runAction('engine.setPhysicsWorld', {
      scope: 'level',
      values: { budget: { threads: 0 }, step: 1 / 120 },
    })

    expect(result.ok ? '' : result.error).toMatch(/budget/)
    expect(physicsOfLevel()).toEqual({})
  })

  it("leave the game the level's gravity alone", () => {
    const level = emptyLevel('Main')
    const settings = gameSettings(PROJECT, {
      ...level,
      settings: { ...level.settings, gravity: 1.62, engine: { physics: { gravity: 'earth' } } },
    })

    expect(settings.world.physics).toMatchObject({ gravity: { x: 0, y: -1.62, z: 0 } })
    // Written on the world as it is made, the engine's physics settings leave its gravity alone.
    const written: string[] = []
    const world = {
      physics: {
        set gravity(value: unknown) {
          written.push(`gravity ${JSON.stringify(value)}`)
        },
      },
    } as unknown as World // only the physics member the start writes
    expect(noteEngineSettings(world, settings.engine)).toEqual([])
    expect(written).toEqual([])
  })
})
