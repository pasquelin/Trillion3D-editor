import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { z } from 'zod'
import { Project } from '@/model/project'
import { useProjectStore } from '@/stores/project'
import { allActions, defineAction, registerActions, runAction, toolDescriptors } from './registry'

/** How many times an action of the `weather` module — any module — ran. */
let ran = 0

/** An action of the module, as `physicsAsset.*` are of the physics. */
const raining = defineAction({
  name: 'weather.rain',
  title: 'actions.level.save',
  description: 'Stands for an action of a module.',
  input: z.object({}),
  risk: 'edit',
  module: 'weather',
  run: () => void ran++,
})

/** An action of the module only for some of what it is given, as `level.addActor`'s kinds. */
const sky = defineAction({
  name: 'weather.sky',
  title: 'actions.level.save',
  description: 'Stands for an action of a module by its input.',
  input: z.object({ wet: z.boolean() }),
  risk: 'edit',
  module: ({ wet }) => [wet ? 'weather' : undefined],
  run: () => void ran++,
})

function project(modules?: Record<string, boolean>): void {
  const opened = Project.parse({
    format: 't3d-project',
    version: 1,
    id: 'modules',
    name: 'Modules',
    description: '',
    startLevel: 'Scenes/Main.scene.json',
    created: 1,
    template: 'blank',
    ...(modules && { modules }),
  })
  useProjectStore.setState({ project: opened })
}

beforeAll(() => registerActions([raining, sky]))

beforeEach(() => {
  ran = 0
})

describe('an action of a module the project switched off', () => {
  it('is refused, saying the module is off and where it comes back, in the person’s words too', async () => {
    project({ weather: false })

    const result = await runAction('weather.rain', {}, 'mcp')

    expect(result).toMatchObject({ ok: false })
    if (result.ok) throw new Error('weather.rain ran')
    expect(result.error).toMatch(/weather module is switched off.*Edit › Modules/)
    expect(result.toPerson?.[0]).toContain('Édition › Modules')
    expect(ran).toBe(0)
  })

  // An agent finds it, and reads why it is refused when it calls it.
  it('stays listed for agents', () => {
    project({ weather: false })

    expect(allActions().map(def => def.name)).toContain('weather.rain')
    expect(toolDescriptors().map(tool => tool.action)).toContain('weather.rain')
  })

  it('runs while the module is on, and for what its input asks of no module', async () => {
    project({ weather: false })
    expect((await runAction('weather.sky', { wet: false }, 'mcp')).ok).toBe(true)
    expect((await runAction('weather.sky', { wet: true }, 'mcp')).ok).toBe(false)

    project(undefined)
    expect((await runAction('weather.rain', {}, 'mcp')).ok).toBe(true)
    expect((await runAction('weather.sky', { wet: true }, 'mcp')).ok).toBe(true)
    expect(ran).toBe(3)
  })
})
