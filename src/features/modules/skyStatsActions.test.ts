// @vitest-environment jsdom
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { registerAllActions } from '@/core/actions/catalog'
import { runAction } from '@/core/actions/registry'
import { emptyLevel } from '@/model/factory'
import { Project } from '@/model/project'
import { openLevel } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'

/**
 * The editor's actions as an agent finds them, against the whole catalog: every one that sets
 * the sky or the statistics overlay up is refused while the project switches its module off — by
 * its own tag, by the setting or the flag it writes —, and none of the rest is.
 */

const DUSK = 'Skyboxes/Dusk.gltf'

/** A project whose word on the modules is `modules`, a sky on its disk. */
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
  useProjectStore.setState({ project: opened, fs: memoryFileSystem({ [DUSK]: '{}' }) })
}

/** The refusal of an action of a module switched off (`moduleOffSaid`). */
const OFF = /The (sky|stats) module is switched off/

/** What `name` answers an agent asking `input`: its refusal, or nothing when it ran. */
async function said(name: string, input: unknown): Promise<string> {
  const result = await runAction(name, input, 'mcp')
  return result.ok ? '' : result.error
}

beforeAll(() => registerAllActions())

beforeEach(() => {
  project({ sky: false, stats: false })
  openLevel('Scenes/Main.scene.json', emptyLevel('Main'))
})

describe('an agent setting the sky or the statistics up while the project switches them off', () => {
  it.each([
    ['level.updateSettings', { sky: false }],
    ['level.updateSettings', { skybox: DUSK }],
    ['skybox.list', {}],
    ['skybox.openPicture', { source: 'Images/Wall.png' }],
    ['files.open', { path: DUSK }],
    ['viewport.setShowFlags', { fog: false }],
    ['engine.debug', { stats: true }],
    ['engine.debug', { debug: true }],
  ])('is refused %s %j, told where it comes back', async (name, input) => {
    expect(await said(name, input)).toMatch(OFF)
  })

  // The colour behind a scene is its own, drawn without the sky; the other flags are the editor's.
  it.each([
    ['level.updateSettings', { background: '#000000' }],
    ['viewport.setShowFlags', { icons: false }],
    ['engine.debug', { view: 'beauty' }],
  ])('is not refused %s %j, of no module', async (name, input) => {
    expect(await said(name, input)).not.toMatch(OFF)
  })

  it('is answered again once the modules are back on', async () => {
    project(undefined)

    expect(await said('level.updateSettings', { sky: false })).toBe('')
    expect(await said('viewport.setShowFlags', { fog: false })).toBe('')
  })
})
