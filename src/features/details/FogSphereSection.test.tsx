// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { registerActions, runAction } from '@/core/actions/registry'
import { LEVEL_ACTIONS } from '@/features/level/actions'
import { createActor, emptyLevel } from '@/model/factory'
import { parseLevel, type ActorOf } from '@/model/level'
import { closeLevel, openLevel, useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { projectOfModules } from '@/testing/project-fixtures'
import { fogSphereFields } from './FogSphereSection'

function fog(fields: Partial<ActorOf<'fogSphere'>> = {}): ActorOf<'fogSphere'> {
  const actor = createActor('fogSphere')
  if (actor.kind !== 'fogSphere') throw new Error('not a fog sphere')
  return { ...actor, ...fields }
}

const spheres = () =>
  (useLevelStore.getState().level?.actors ?? []).filter(one => one.kind === 'fogSphere')

const waiting = (fields: Partial<ActorOf<'fogSphere'>>) =>
  fogSphereFields(fog(fields)).flatMap(row => (row.blocked ? [row.name] : []))

beforeAll(() => {
  registerActions(LEVEL_ACTIONS)
})

afterEach(() => {
  closeLevel()
  useProjectStore.setState({ project: null })
})

describe('the rows of a Fog Sphere', () => {
  it('wait on a density above 0, the one at 0 left live as the way out', () => {
    expect(waiting({})).toEqual(['emissiveIntensity'])
    expect(waiting({ emissive: '#ff0000' })).toEqual([])
    expect(waiting({ radialDensity: 0 })).toHaveLength(9)
    expect(waiting({ radialDensity: 0 })).not.toContain('radialDensity')
    expect(waiting({ heightDensity: 0 })).not.toContain('heightDensity')
  })

  it('leave both densities live while both are 0', () => {
    const held = waiting({ radialDensity: 0, heightDensity: 0 })
    expect(held).toHaveLength(8)
    expect(held).not.toContain('radialDensity')
    expect(held).not.toContain('heightDensity')
  })
})

describe('a Fog Sphere in a scene, by the actions an agent runs', () => {
  it('is placed, edited, copied, undone and saved', async () => {
    useProjectStore.setState({ fs: memoryFileSystem() })
    openLevel('Scenes/Main.scene.json', emptyLevel('Main'))
    await runAction('level.addActor', { kind: 'fogSphere', patch: { radialDensity: 2 } }, 'mcp')
    const [placed] = spheres()
    expect(placed?.radialDensity).toBe(2)

    await runAction(
      'level.updateActor',
      { id: placed?.id, patch: { albedo: '#ccddff', sortPriority: 3 } },
      'mcp',
    )
    await runAction('level.duplicate', { ids: [placed?.id] }, 'mcp')
    expect(spheres()).toHaveLength(2)
    expect(spheres()[1]).toMatchObject({ radialDensity: 2, albedo: '#ccddff', sortPriority: 3 })

    const { level } = useLevelStore.getState()
    const saved = parseLevel(JSON.parse(JSON.stringify(level)))
    expect(saved.ok && saved.level.actors).toEqual(level?.actors)

    await runAction('level.undo', {}, 'mcp')
    expect(spheres()).toHaveLength(1)
    await runAction('level.undo', {}, 'mcp')
    expect(spheres()[0]?.albedo).toBeUndefined()
  })

  it('is refused while the project switches the fog off', async () => {
    useProjectStore.setState({
      fs: memoryFileSystem(),
      project: projectOfModules({ fog: false }),
    })
    openLevel('Scenes/Main.scene.json', emptyLevel('Main'))
    expect(await runAction('level.addActor', { kind: 'fogSphere' }, 'mcp')).toMatchObject({
      ok: false,
    })
    expect(spheres()).toHaveLength(0)
  })
})
