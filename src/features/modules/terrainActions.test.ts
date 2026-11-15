// @vitest-environment jsdom
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { registerAllActions } from '@/core/actions/catalog'
import { runAction } from '@/core/actions/registry'
import { emptyLevel } from '@/model/factory'
import { Project } from '@/model/project'
import { reliefLayer } from '@/shared/domain/world'
import { openLevel } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'

/**
 * The editor's actions as an agent finds them, against the whole catalog: every one that works the
 * landscape — the terrain.* actions, the grass, a terrain filled, a type's terrain layers, a
 * stroke landing on terrains, the Landscape mode — is refused while the project switches the
 * terrain off, and the foliage's other work is not.
 */

/** A project whose word on the modules is `modules`. */
function project(modules?: Record<string, boolean>): void {
  const opened = Project.parse({
    format: 't3d-project',
    version: 1,
    id: 'terrain',
    name: 'Terrain',
    description: '',
    startLevel: 'Scenes/Main.scene.json',
    created: 1,
    template: 'blank',
    ...(modules && { modules }),
  })
  useProjectStore.setState({ project: opened, fs: memoryFileSystem({}) })
}

/** The refusal of an action of a module switched off (`moduleOffSaid`). */
const OFF = /The terrain module is switched off/

/** What `name` answers an agent asking `input`: its refusal, or nothing when it ran. */
async function said(name: string, input: unknown): Promise<string> {
  const result = await runAction(name, input, 'mcp')
  return result.ok ? '' : result.error
}

beforeAll(() => registerAllActions())

beforeEach(() => {
  project({ terrain: false })
  const hills = reliefLayer({ assetId: 'Terrain/Hills/height.exr' }, { id: 'hills' })
  openLevel('Scenes/Main.scene.json', { ...emptyLevel('Main'), world: { layers: [hills] } })
})

describe('an agent working the landscape while the project switches the terrain off', () => {
  it.each([
    ['terrain.list', {}],
    ['terrain.heightAt', { x: 0, z: 0 }],
    ['terrain.surfaceAt', { x: 0, z: 0 }],
    ['terrain.setLayerInfo', { id: 'hills', channel: 'r', friction: 0.5 }],
    ['terrain.grow', { id: 'hills', plusX: 1 }],
    ['terrain.listSplines', {}],
    ['foliage.addGrass', { layer: 'r' }],
    ['foliage.removeGrass', { id: 'grass' }],
    ['foliage.fill', { terrainId: 'hills' }],
    ['foliage.updateType', { id: 'pine', placement: { landscapeLayers: ['r'] } }],
    ['foliage.setTool', { filters: { landscape: false } }],
    ['editor.setMode', { mode: 'landscape' }],
  ])('is refused %s %j, told where it comes back', async (name, input) => {
    expect(await said(name, input)).toMatch(OFF)
  })

  // A box filled, a type's own settings, the foliage listed: the foliage's, of no module yet.
  it.each([
    ['foliage.fill', { actorId: 'crate' }],
    ['foliage.updateType', { id: 'pine', placement: { randomYaw: false } }],
    ['foliage.setTool', { filters: { staticMesh: false } }],
    ['foliage.list', {}],
  ])('is not refused %s %j, of no module switched off', async (name, input) => {
    expect(await said(name, input)).not.toMatch(OFF)
  })

  it('is answered again once the terrain is back on', async () => {
    project(undefined)

    expect(await said('terrain.list', {})).toBe('')
  })
})
