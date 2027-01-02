// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { registerAllActions } from '@/core/actions/catalog'
import { runAction, toolDescriptors } from '@/core/actions/registry'
import { holdFoliageView } from '@/engine/foliageViewRegistry'
import { creatablesOfRole } from '@/features/document/creatable'
import {
  bladesVariety,
  foliageBlockingVolume,
  foliageType,
  foliageVolume,
  grassType,
  grassVariety,
} from '@/features/foliage/foliageDefaults'
import { useFoliageStore } from '@/features/foliage/foliageStore'
import { libraryKindsIn } from '@/features/library/libraryCatalog'
import { useFrontDocument } from '@/features/shell/documents'
import { panelRefusal, panelsOffered, type PanelState } from '@/features/shell/panels'
import { modesOf } from '@/features/viewport/documentModes'
import { emptyLevel, meshActor } from '@/model/factory'
import { createCellEdit } from '@/model/foliageInstances'
import type { Level } from '@/model/level'
import { setFoliageInstances } from '@/model/foliageEdits'
import { ALL_DRAWN } from '@/runtime/foliageSurface'
import { editLevel, openLevel, SCENE_DOCUMENT, undoLevel, useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { parsedProject } from '@/testing/project-fixtures'
import { usesOf } from './moduleUsage'

/**
 * The Foliage mode as an agent and a person find it while the project switches the foliage off:
 * every action that places, edits, selects or draws placed foliage is refused, saying where it
 * comes back, its type files are offered nowhere, and the scene's types and instances are left as
 * they were; the grass, the terrain's, works on, and the mode and its panel with it — both gone
 * once the terrain is off too.
 */

const PINE = 'Models/Pine/native/full/manifest.json'
const OFF = /The foliage module is switched off/

/** A project whose word on the modules is `modules`. */
function project(modules?: Record<string, boolean>): void {
  useProjectStore.setState({ project: parsedProject(modules), fs: memoryFileSystem({}) })
}

/** A scene with a pine standing at the origin, a volume growing it, a meadow and a crate. */
function scene(): Level {
  const cells = createCellEdit({ chunks: [] })
  cells.add({ x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, sx: 1, sy: 1, sz: 1, offset: 0, tag: 0 })
  const pine = foliageType({ id: 'pine', mesh: PINE, instances: { chunks: cells.chunks() } })
  return {
    ...emptyLevel('Main'),
    actors: [{ ...meshActor('box', 'Crate'), id: 'crate' }],
    foliage: {
      types: [pine],
      volumes: [foliageVolume({ id: 'wood', tag: 1, types: ['pine'] })],
      grass: [grassType({ id: 'meadow' })],
    },
  }
}

/** What `name` answers an agent asking `input`: its refusal, or nothing when it ran. */
async function said(name: string, input: unknown): Promise<string> {
  const result = await runAction(name, input, 'mcp')
  return result.ok ? '' : result.error
}

const foliageNow = () => useLevelStore.getState().level?.foliage

beforeAll(() => registerAllActions())

beforeEach(() => {
  project({ foliage: false })
  useFrontDocument.setState({ id: 'level' })
  useFoliageStore.setState({ tool: null, active: ['pine'], selection: {} })
  openLevel('Scenes/Main.scene.json', scene())
})

afterEach(() => useProjectStore.setState({ project: null, fs: null }))

describe('an agent working the placed foliage while the project switches the foliage off', () => {
  it.each([
    ['foliage.addType', { mesh: PINE }],
    ['foliage.createTypeAsset', { name: 'Fir' }],
    ['foliage.updateType', { id: 'pine', enabled: false }],
    ['foliage.removeType', { id: 'pine' }],
    ['foliage.setTool', { tool: 'paint' }],
    ['foliage.paint', { points: [[0, 0]] }],
    ['foliage.erase', { points: [[0, 0]], eraseDensity: 0 }],
    ['foliage.placeSingle', { at: [1, 1] }],
    ['foliage.fill', { actorId: 'crate' }],
    ['foliage.select', { mode: 'all' }],
    ['foliage.removeSelected', {}],
    ['foliage.transformSelected', { offset: [1, 0, 0] }],
    ['foliage.instances', { id: 'pine' }],
    ['foliage.frame', {}],
    ['foliage.addVolume', {}],
    ['foliage.resimulate', { id: 'wood' }],
    ['foliage.removeVolume', { id: 'wood' }],
    ['foliage.addBlockingVolume', {}],
  ])('is refused %s %j, the scene’s foliage untouched', async (name, input) => {
    const before = foliageNow()

    expect(await said(name, input)).toMatch(OFF)
    expect(foliageNow()).toBe(before)
  })

  // The listing is of the mode: what the panel shows, the grass alone.
  it('lists the grass alone, the types and the volumes back with the module', async () => {
    const listed = await runAction('foliage.list', {}, 'mcp')
    expect(listed).toMatchObject({ ok: true, data: { types: [], volumes: [] } })
    expect(listed).toMatchObject({ data: { grass: [{ id: 'meadow' }] } })

    project(undefined)
    const back = await runAction('foliage.list', {}, 'mcp')
    expect(back).toMatchObject({ data: { types: [{ id: 'pine', instanceCount: 1 }] } })
  })

  // An agent trusting the tool's types would be refused at foliage.updateType.
  it('names no type it left out as checked or shown in Details', async () => {
    useFoliageStore.setState({ current: 'pine' })

    const listed = await runAction('foliage.list', {}, 'mcp')
    expect(listed).toMatchObject({ ok: true, data: { tool: { active: [], current: null } } })

    project(undefined)
    const back = await runAction('foliage.list', {}, 'mcp')
    expect(back).toMatchObject({ data: { tool: { active: ['pine'], current: 'pine' } } })
  })

  // Half its numbers are the grass's, the terrain's: offered as the mode is.
  it('answers foliage.stats, the placed foliage at 0, while the terrain is on', async () => {
    const stats = { placements: 0, visible: 0, budget: 1, densityScale: ALL_DRAWN }
    const letGo = holdFoliageView(SCENE_DOCUMENT, {
      stats: () => stats,
      frameSelection: () => false,
    })
    try {
      const off = await runAction('foliage.stats', {}, 'mcp')
      expect(off).toMatchObject({ ok: true, data: { instances: 0, densityScale: ALL_DRAWN } })

      project(undefined)
      const on = await runAction('foliage.stats', {}, 'mcp')
      expect(on).toMatchObject({ ok: true, data: { instances: 1 } })

      project({ foliage: false, terrain: false })
      expect(await said('foliage.stats', {})).toMatch(OFF)
    } finally {
      letGo()
    }
  })
})

describe('the foliage listing while the project switches the terrain off', () => {
  // The grass is the terrain's: the panel hides it, and no world builds it.
  it('leaves the grass out, the types and what the tool names listed', async () => {
    project({ terrain: false })
    useFoliageStore.setState({ current: 'pine' })

    const listed = await runAction('foliage.list', {}, 'mcp')
    expect(listed).toMatchObject({
      ok: true,
      data: { grass: [], types: [{ id: 'pine' }], tool: { active: ['pine'], current: 'pine' } },
    })
    expect(foliageNow()?.grass).toHaveLength(1)
  })
})

describe('the grass while the project switches the foliage off', () => {
  // The terrain's alone: grown on its paint, it works with the foliage off.
  it('is added, changed and removed, every placed instance written back as it was', async () => {
    const types = foliageNow()?.types
    const volumes = foliageNow()?.volumes

    expect(await said('foliage.addGrass', { layer: 'g' })).toBe('')
    expect(await said('foliage.updateGrass', { id: 'meadow', name: 'Lawn' })).toBe('')
    expect(await said('foliage.removeGrass', { id: 'meadow' })).toBe('')
    expect(foliageNow()?.grass).toHaveLength(1)
    expect(foliageNow()?.types).toBe(types)
    expect(foliageNow()?.volumes).toBe(volumes)

    project(undefined)
    expect(await said('foliage.instances', { id: 'pine' })).toBe('')
  })

  it('keeps the Foliage mode and its panel, gone once the terrain is off too', async () => {
    const scenePanels = (modules: Record<string, boolean>) => {
      const state: PanelState = { documentKind: 'level', materialType: null, modules }
      return panelsOffered('foliage', state).map(spec => spec.id)
    }

    expect(await said('editor.setMode', { mode: 'foliage' })).toBe('')
    expect(modesOf('level', { foliage: false })).toContain('foliage')
    expect(scenePanels({ foliage: false })).toContain('foliage')
    expect(scenePanels({ terrain: false })).toContain('foliage')

    project({ foliage: false, terrain: false })
    expect(await said('editor.setMode', { mode: 'foliage' })).toMatch(OFF)
    expect(await said('foliage.list', {})).toMatch(OFF)
    expect(modesOf('level', { foliage: false, terrain: false })).not.toContain('foliage')
    expect(scenePanels({ foliage: false, terrain: false })).not.toContain('foliage')
    const both: PanelState = {
      documentKind: 'level',
      materialType: null,
      modules: { foliage: false, terrain: false },
    }
    expect(panelRefusal('foliage', both)).toMatch(OFF)
  })
})

describe('the foliage’s tool and selection, as the project switches the foliage off', () => {
  // No brush in hand, no handle up over instances no world builds; the brush's settings stay.
  it('are put down, the checked types kept', () => {
    project(undefined)
    useFoliageStore.setState({ tool: 'select', selection: { pine: ['0,0,0'] } })

    project({ foliage: false })

    expect(useFoliageStore.getState()).toMatchObject({ tool: null, selection: {} })
    expect(useFoliageStore.getState().active).toEqual(['pine'])
  })

  /** The pines moved to a new state by one edit, as a stroke or a gizmo drag does. */
  function pinesEdited(): void {
    editLevel('foliage:test:edit', level => {
      const pine = level.foliage?.types.find(type => type.id === 'pine')
      if (!pine) throw new Error('no pine')
      return setFoliageInstances(level, 'pine', { ...pine.instances })
    })
  }

  // No selection dots over pines no world draws: each state keeps its own, back with the module.
  it('give no selection back at an undo while it is off, and bring it back with it', () => {
    project(undefined)
    useFoliageStore.setState({ selection: { pine: ['0,0,0'] } })
    pinesEdited()
    useFoliageStore.setState({ selection: { pine: ['0,0,1'] } })
    project({ foliage: false })

    expect(undoLevel()).toBe(true)
    expect(useFoliageStore.getState().selection).toEqual({})

    project(undefined)
    expect(useFoliageStore.getState().selection).toEqual({ pine: ['0,0,0'] })
  })

  it('bring the selection back with the module, another module switched meanwhile', () => {
    project(undefined)
    useFoliageStore.setState({ selection: { pine: ['0,0,0'] } })

    project({ foliage: false })
    project({ foliage: false, physics: false })
    expect(useFoliageStore.getState().selection).toEqual({})

    project({ physics: false })
    expect(useFoliageStore.getState().selection).toEqual({ pine: ['0,0,0'] })
  })

  // Every write redraws the marks, refreshes the gizmo and draws each reader again.
  it('write nothing where nothing changes: another module, or nothing in hand', () => {
    let writes = 0
    const stop = useFoliageStore.subscribe(() => {
      writes += 1
    })

    project({ foliage: false, physics: false })
    project({ foliage: false })
    project(undefined)
    project({ foliage: false })
    stop()

    expect(writes).toBe(0)
  })
})

describe('the foliage type files while the project switches the foliage off', () => {
  // Listed and kept in the Content Browser; made nowhere: New, File › New file, the « + ».
  it('are offered by no New row nor the Library, and refused by name', async () => {
    expect(creatablesOfRole('models', { foliage: false })).not.toContain('foliageType')
    expect(creatablesOfRole('models', undefined)).toContain('foliageType')
    expect(libraryKindsIn({ foliage: false })).not.toContain('foliageType')
    expect(await said('library.list', { kind: 'foliageType' })).toMatch(OFF)
  })
})

describe('what a project uses the foliage for', () => {
  it('counts the scenes with placed foliage, those with nothing placed, and the type files', () => {
    // Nothing placed, each still loses from its panel what the foliage's: a type, a volume.
    const typed = {
      ...emptyLevel('Typed'),
      foliage: { types: [foliageType({ id: 'x', mesh: PINE })], volumes: [] },
    }
    const sown = {
      ...emptyLevel('Sown'),
      foliage: { types: [], volumes: [foliageVolume({ id: 'v', tag: 1, types: [] })] },
    }
    const glade = {
      ...emptyLevel('Glade'),
      foliage: { types: [], volumes: [], blockingVolumes: [foliageBlockingVolume({ id: 'b' })] },
    }
    const levels = [scene(), typed, sown, glade, emptyLevel('None')]
    const files = ['Models/Pine.foliage.json', 'Models/Pine/native/full/manifest.json']

    expect(usesOf('foliage', { levels, files })).toEqual([
      { use: 'plantedScenes', count: 1 },
      { use: 'unplantedScenes', count: 3 },
      { use: 'foliageTypes', count: 1 },
    ])
  })
})

describe('the grass of blades, by an agent', () => {
  const grassNow = (id: string) => foliageNow()?.grass?.find(grass => grass.id === id)

  it('adds a type of blades with no model, at the engine’s defaults', async () => {
    const added = await runAction('foliage.addGrass', { layer: 'g', blades: true }, 'mcp')
    if (!added.ok) throw new Error(added.error)
    const id = useFoliageStore.getState().current ?? ''
    expect(grassNow(id)?.varieties).toEqual([bladesVariety()])
    expect(grassNow(id)?.layer).toBe('g')
  })

  it('changes the varieties of both kinds, each field left out at its default, and undoes it', async () => {
    const before = foliageNow()?.grass
    const varieties = [
      { mesh: PINE, density: 20 },
      { kind: 'blades', density: 4000, endCullDistance: 40, blades: { height: [0.03, 0.08] } },
    ]
    expect(await said('foliage.updateGrass', { id: 'meadow', varieties })).toBe('')
    expect(grassNow('meadow')?.varieties).toEqual([
      grassVariety({ mesh: PINE, density: 20 }),
      bladesVariety({ density: 4000, endCullDistance: 40, blades: { height: [0.03, 0.08] } }),
    ])
    // Only a nearer end given: the thinning begins there, as the engine's.
    expect(grassNow('meadow')?.varieties[1]).toMatchObject({ startCullDistance: 40 })
    undoLevel()
    expect(foliageNow()?.grass).toBe(before)
  })

  it('refuses blades out of the engine’s bounds, the scene left as it was', async () => {
    const before = foliageNow()?.grass
    const tall = [{ kind: 'blades', blades: { height: [0.8, 0.2] } }]
    expect(await said('foliage.updateGrass', { id: 'meadow', varieties: tall })).not.toBe('')
    const dense = [{ kind: 'blades', density: 600_000 }]
    expect(await said('foliage.updateGrass', { id: 'meadow', varieties: dense })).not.toBe('')
    expect(foliageNow()?.grass).toBe(before)
  })

  it('gives copies their layer range and shadows, and refuses more of them than the engine grows', async () => {
    const before = foliageNow()?.grass
    const dense = [{ mesh: PINE, density: 1001 }]
    expect(await said('foliage.updateGrass', { id: 'meadow', varieties: dense })).not.toBe('')
    expect(foliageNow()?.grass).toBe(before)
    const varieties = [
      { mesh: PINE, density: 1000, allowedDensityRange: [0.2, 0.8], castShadow: false },
    ]
    expect(await said('foliage.updateGrass', { id: 'meadow', varieties })).toBe('')
    expect(grassNow('meadow')?.varieties).toEqual([
      grassVariety({
        mesh: PINE,
        density: 1000,
        allowedDensityRange: [0.2, 0.8],
        castShadow: false,
      }),
    ])
    undoLevel()
  })

  it('publishes both kinds of variety in its tool’s schema', () => {
    const tool = toolDescriptors().find(one => one.action === 'foliage.updateGrass')
    const schema = JSON.stringify(tool?.inputSchema)
    expect(schema).toContain('"blades"')
    expect(schema).toContain('heightLayer')
    expect(schema).toContain('"mesh"')
    expect(tool?.description).toContain('kind "blades"')
  })
})
