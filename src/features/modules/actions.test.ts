import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { registerActions, runAction } from '@/core/actions/registry'
import type { EngineModule, EngineSchema } from '@/engine/engineSchema'
import { createActor, emptyLevel, meshActor } from '@/model/factory'
import type { Actor, Level } from '@/model/level'
import type { Project } from '@/model/project'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { MODULE_ACTIONS } from './actions'
import { MODULE_USAGE, usesOf } from './moduleUsage'

const engineModule = (name: string, requires: string[] = []): EngineModule => ({
  name,
  summary: `The ${name}.`,
  requires,
  parts: [],
  enabledByDefault: false,
})

/** The engine's table as these tests have it: water needs physics, which no module does today. */
const TABLE = [engineModule('sky'), engineModule('physics'), engineModule('water', ['physics'])]

vi.mock('@/engine/engineSchema', async importOriginal => ({
  ...(await importOriginal<typeof import('@/engine/engineSchema')>()),
  // `as`: the modules are all these actions read of the schema.
  loadEngineSchema: async () => ({ modules: TABLE }) as unknown as EngineSchema,
}))

/** The project as written: `updateProject` merges its modules as the real one does. */
vi.mock('@/project/projects', async () => {
  const { withModuleWords } = await import('@/engine/projectModules')
  const { useProjectStore: store } = await import('@/stores/project')
  return {
    updateProject: async ({ modules }: { modules: Record<string, boolean> }) => {
      const project = store.getState().project
      // `as`: the test's project carries only the modules these actions read and write.
      const next = { ...project, modules: withModuleWords(project?.modules, modules) } as Project
      store.setState({ project: next })
      return next
    },
  }
})

const levelOf = (name: string, actors: Actor[]): Level => ({ ...emptyLevel(name), actors })
const body = (name: string): Actor => ({ ...meshActor('box', name), physics: 'dynamic' })
/** A model whose skeleton is simulated by its ragdoll. */
function ragdolled(): Actor {
  const model = createActor('model')
  return model.kind === 'model' ? { ...model, ragdoll: {} } : model
}

/** Two scenes, neither open: a body and a joint in one, a body and a ragdoll in the other. */
function openProject(modules?: Record<string, boolean>): void {
  const fs = memoryFileSystem({
    'Scenes/A.scene.json': JSON.stringify(
      levelOf('A', [body('Crate'), body('Door'), createActor('constraint')]),
    ),
    'Scenes/B.scene.json': JSON.stringify(levelOf('B', [body('Ball'), ragdolled()])),
    'Models/Hero.physics.json': '{}',
  })
  // `as`: the actions read the project's modules alone.
  useProjectStore.setState({ project: { modules } as Project, fs })
}

beforeAll(() => registerActions(MODULE_ACTIONS))

beforeEach(() => openProject())

const refusal = async (input: unknown): Promise<string> => {
  const result = await runAction('modules.set', input)
  if (result.ok) throw new Error('modules.set was not refused')
  return result.error
}

describe('modules.list', () => {
  it('lists each module with what it needs, what needs it, its word and its uses', async () => {
    const result = await runAction('modules.list')

    expect(result).toEqual({
      ok: true,
      data: [
        {
          name: 'sky',
          summary: 'The sky.',
          requires: [],
          requiredBy: [],
          enabled: true,
          // Both scenes stand under the engine's sky, as every new scene does.
          uses: { skies: 2, hungSkies: 0, skyFiles: 0 },
        },
        {
          name: 'physics',
          summary: 'The physics.',
          requires: [],
          requiredBy: ['water'],
          enabled: true,
          uses: {
            bodies: 3,
            constraints: 1,
            machines: 0,
            ragdolls: 1,
            ragdollAssets: 1,
            characters: 0,
          },
        },
        {
          name: 'water',
          summary: 'The water.',
          requires: ['physics'],
          requiredBy: [],
          enabled: true,
          uses: { waters: 0, waterExclusions: 0 },
        },
      ],
    })
  })

  // A count its description does not name is a number an agent cannot read: the effects', the
  // foliage's and the animation's were not.
  it('says what each count of each module counts', () => {
    const said = MODULE_ACTIONS.find(action => action.name === 'modules.list')?.description ?? ''
    const none = { levels: [], files: [] }
    const unnamed = Object.keys(MODULE_USAGE)
      .flatMap(name => usesOf(name, none).map(({ use }) => use))
      .filter(use => !said.includes(use))

    expect(unnamed).toEqual([])
  })
})

describe('modules.set', () => {
  it('refuses a name the engine has no module of', async () => {
    expect(await refusal({ name: 'weather', enabled: false })).toContain('sky, physics, water')
  })

  // Counted over both scenes, not the open one alone: none is open here.
  it('refuses to switch off what the project uses, giving the counts, until acknowledged', async () => {
    openProject({ water: false })
    const said = await refusal({ name: 'physics', enabled: false })

    expect(said).toContain('bodies 3, constraints 1, ragdolls 1, ragdollAssets 1')
    expect(said).not.toContain('machines')
    expect(useProjectStore.getState().project?.modules).toEqual({ water: false })

    await runAction('modules.set', { name: 'physics', enabled: false, acknowledgeUse: true })
    expect(useProjectStore.getState().project?.modules).toEqual({ water: false, physics: false })
  })

  it('refuses to switch off a module that modules still on require, until asked along', async () => {
    const said = await refusal({ name: 'physics', enabled: false, acknowledgeUse: true })

    expect(said).toContain('water require physics')
    expect(useProjectStore.getState().project?.modules).toBeUndefined()

    const input = { name: 'physics', enabled: false, acknowledgeUse: true, withDependents: true }
    expect(await runAction('modules.set', input)).toEqual({
      ok: true,
      data: { physics: false, water: false },
    })
    expect(useProjectStore.getState().project?.modules).toEqual({ physics: false, water: false })
  })

  it('switches on with a module what it requires, asking nothing', async () => {
    openProject({ physics: false, water: false })

    await runAction('modules.set', { name: 'water', enabled: true })

    expect(useProjectStore.getState().project?.modules).toBeUndefined()
  })
})
