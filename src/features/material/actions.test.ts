import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import tableJson from '../../../public/engine/material-graph.json'
import { registerActions, runAction } from '@/core/actions/registry'
import { LEVEL_ACTIONS } from '@/features/level/actions'
import { emptyLevel, meshActor } from '@/model/factory'
import { addActors } from '@/model/edits'
import type { MaterialAsset, MaterialFile } from '@/model/materialAsset'
import { shownGraph } from '@/model/materialDrawn'
import { MaterialNodeTable } from '@/model/materialNodeTable'
import { readMaterialText } from '@/model/materialMtlx'
import { openLevel, undoLevel, useLevelStore } from '@/stores/level'
import { projectFs, useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { readText } from '@/vfs/types'
import { MATERIAL_ACTIONS } from './actions'
import { useGraphClipboard } from './materialClipboard'
import { materialDocuments } from './materialDocuments'

vi.mock('@/engine/materialNodes', async () => ({
  loadMaterialNodes: async () => MaterialNodeTable.parse(tableJson),
}))

/** The engine's compiler runs in a page; here it is handed the graph, and finds nothing. */
const checked = vi.hoisted(() => {
  const kinds: string[] = []
  return { kinds }
})
vi.mock('@/engine/materialCheck', async () => {
  const { materialCheckMock } = await import('@/testing/materialCheck-fixtures')
  return materialCheckMock(file => {
    checked.kinds = file.graph?.nodes.map(node => node.kind) ?? []
  })
})

const ok = async (name: string, input: unknown) => {
  const result = await runAction(name, input)
  if (!result.ok) throw new Error(result.error)
  return result.data
}

/** What an action answered, read through the shape a test expects of it. */
const Answer = z.object({
  path: z.string().optional(),
  id: z.string().optional(),
  parameters: z.array(z.unknown()).optional(),
})
const answer = async (name: string, input: unknown) => Answer.parse(await ok(name, input))
const pathOf = async (name: string, input: unknown) => (await answer(name, input)).path ?? ''

const box = meshActor('box', 'Box')

beforeAll(() => registerActions([...LEVEL_ACTIONS, ...MATERIAL_ACTIONS]))

beforeEach(() => {
  useProjectStore.setState({ fs: memoryFileSystem(), roles: {} })
  materialDocuments.useEntries.setState({ entries: {} })
  useGraphClipboard.setState({ clip: null })
  openLevel('Scenes/Main.scene.json', addActors(emptyLevel('Main'), [box]))
})

const asset = (path: string) => materialDocuments.held(path).value

const asMaterialFile = (held: MaterialAsset): MaterialFile => {
  if (held.type !== 'material') throw new Error(`A ${held.type}, not a material`)
  return held
}

describe('the material actions', () => {
  it('makes a material from a template, written as MaterialX in the materials folder', async () => {
    const made = await ok('material.create', { template: 'graph', name: 'Rock', open: false })
    expect(made).toMatchObject({ path: 'Materials/Rock.mtlx' })
    const text = await readText(projectFs(), 'Materials/Rock.mtlx')
    expect(text.startsWith('<?xml')).toBe(true)
    expect(readMaterialText(text, 'Materials/Rock.mtlx').asset).toEqual(
      asset('Materials/Rock.mtlx'),
    )
  })

  it('makes an instance whose overrides read over its parent, and gives one back', async () => {
    await ok('material.create', { template: 'graph', name: 'Rock', open: false })
    const path = await pathOf('material.create', { parent: 'Materials/Rock.mtlx', open: false })
    expect(path).toBe('Materials/Rock_Inst.mtlx')
    await ok('material.setParameter', { path, name: 'Roughness', value: 0.1 })
    const read = await answer('material.get', { path })
    expect(read.parameters).toContainEqual(
      expect.objectContaining({ name: 'Roughness', value: 0.1, overridden: true }),
    )
    await ok('material.setParameter', { path, name: 'Roughness', value: null })
    expect(asset(path)).toMatchObject({ overrides: {} })
    expect(
      (await runAction('material.setParameter', { path, name: 'Roughness', value: '#fff' })).ok,
    ).toBe(false)
  })

  it('refuses a parent that would loop back to the instance', async () => {
    await ok('material.create', { template: 'default', name: 'Base', open: false })
    await ok('material.create', { parent: 'Materials/Base.mtlx', name: 'A', open: false })
    await ok('material.create', { parent: 'Materials/A.mtlx', name: 'B', open: false })
    const loop = await runAction('material.setParent', {
      path: 'Materials/A.mtlx',
      parent: 'Materials/B.mtlx',
    })
    expect(loop.ok).toBe(false)
  })

  it('gives a material without a graph its starting graph with its first node', async () => {
    await ok('material.create', { template: 'default', name: 'Bare', open: false })
    const path = 'Materials/Bare.mtlx'
    await ok('material.addNode', { path, kind: 'constant' })
    expect(asset(path)).toMatchObject({
      graph: { outputs: { baseColor: {}, roughness: {}, metallic: {} } },
    })
    // One step: undone, the material is as it was, without a graph.
    await ok('material.undo', { path })
    expect(asset(path)).not.toHaveProperty('graph')
  })

  it('edits a node of the starter graph the editor draws a material without a graph as', async () => {
    await ok('material.create', { template: 'default', name: 'Bare', open: false })
    const path = 'Materials/Bare.mtlx'
    const drawn = shownGraph(asMaterialFile(asset(path)), MaterialNodeTable.parse(tableJson))
    const metallic = drawn.graph?.nodes.find(node => node.props.name === 'Metallic')
    if (!metallic) throw new Error('The starter graph has no Metallic node')

    await ok('material.setNode', { path, id: metallic.id, props: { value: 0.8 } })
    const written = asMaterialFile(asset(path))
    expect(written.graph?.nodes.find(node => node.id === metallic.id)?.props.value).toBe(0.8)
    // One step: undone, the material is as it was, without a graph.
    await ok('material.undo', { path })
    expect(asset(path)).not.toHaveProperty('graph')

    // A wire of the starter graph cut, then wired again, and one of its nodes removed.
    await ok('material.disconnect', { path, to: { output: 'metallic' } })
    expect(asMaterialFile(asset(path)).graph?.outputs).not.toHaveProperty('metallic')
    await ok('material.undo', { path })
    await ok('material.connect', {
      path,
      from: { node: metallic.id, output: 0 },
      to: { output: 'specular' },
    })
    expect(asMaterialFile(asset(path)).graph?.outputs.specular?.node).toBe(metallic.id)
    await ok('material.undo', { path })
    await ok('material.removeNodes', { path, ids: [metallic.id] })
    expect(asMaterialFile(asset(path)).graph?.nodes.map(node => node.id)).not.toContain(metallic.id)
    await ok('material.undo', { path })
    expect(asset(path)).not.toHaveProperty('graph')
  })

  it('keeps the material’s own node where it was drawn when a node is added to its right', async () => {
    await ok('material.create', { template: 'default', name: 'Bare', open: false })
    const path = 'Materials/Bare.mtlx'
    await ok('material.addNode', { path, kind: 'constant', x: 40, y: 500 })
    const drawn = asset(path)
    const before = drawn.type === 'material' ? drawn.graph?.result : undefined
    expect(before).toBeDefined()
    await ok('material.addNode', { path, kind: 'vectorParameter', x: 2000, y: 40 })
    const after = asset(path)
    expect(after.type === 'material' ? after.graph?.result : undefined).toEqual(before)
  })

  it('cuts every wire leaving an output at once, and one wire by its end', async () => {
    await ok('material.create', { template: 'default', name: 'Cut', open: false })
    const path = 'Materials/Cut.mtlx'
    // The starter graph: n1's whole colour into baseColor; then its red into specular too.
    await ok('material.connect', {
      path,
      from: { node: 'n1', output: 1 },
      to: { output: 'specular' },
    })
    await ok('material.connect', {
      path,
      from: { node: 'n1', output: 1 },
      to: { output: 'emissive' },
    })
    await ok('material.disconnect', { path, from: { node: 'n1', output: 1 } })
    const outputs = () => {
      const held = asset(path)
      return Object.keys(held.type === 'material' ? (held.graph?.outputs ?? {}) : {})
    }
    expect(outputs()).toEqual(expect.arrayContaining(['baseColor', 'roughness', 'metallic']))
    expect(outputs()).not.toContain('specular')
    expect(outputs()).not.toContain('emissive')
    await ok('material.disconnect', { path, to: { output: 'roughness' } })
    expect(outputs()).not.toContain('roughness')
    // Both, or neither, is refused.
    expect((await runAction('material.disconnect', { path })).ok).toBe(false)
  })

  it('edits a graph as undoable steps, and saves it', async () => {
    await ok('material.create', { template: 'default', name: 'Plain', open: false })
    const path = 'Materials/Plain.mtlx'
    await ok('material.useGraph', { path })
    const { id = '' } = await answer('material.addNode', {
      path,
      kind: 'multiply',
      x: 10,
      y: 20,
      props: { constB: 2 },
    })
    await ok('material.connect', {
      path,
      from: { node: 'n2', output: 0 },
      to: { node: id, input: 'a' },
    })
    await ok('material.connect', {
      path,
      from: { node: id, output: 0 },
      to: { output: 'roughness' },
    })
    expect(asset(path)).toMatchObject({ graph: { outputs: { roughness: { node: id } } } })
    await ok('material.undo', { path })
    expect(asset(path)).toMatchObject({ graph: { outputs: { roughness: { node: 'n2' } } } })
    await ok('material.redo', { path })
    await ok('material.removeNodes', { path, ids: [id] })
    expect(asset(path)).toMatchObject({ graph: { outputs: {} } })
    expect(materialDocuments.isDirty(materialDocuments.held(path))).toBe(true)
    await ok('material.save', { path })
    expect(materialDocuments.isDirty(materialDocuments.held(path))).toBe(false)
  })

  it('makes a function, calls it from a material by its pins, and checks it as one graph', async () => {
    await ok('material.create', { template: 'function', name: 'Glow', open: false })
    const fn = 'Materials/Glow.mtlx'
    await ok('material.setNode', { path: fn, id: 'n1', props: { name: 'Tint' } })
    await ok('material.create', { template: 'default', name: 'Lamp', open: false })
    const path = 'Materials/Lamp.mtlx'
    expect((await runAction('material.addNode', { path, kind: 'functionInput' })).ok).toBe(false)
    const { id = '' } = await answer('material.addNode', {
      path,
      kind: 'functionCall',
      function: fn,
    })
    const lamp = asset(path)
    expect(lamp.type === 'material' ? lamp.graph?.nodes : []).toContainEqual(
      expect.objectContaining({ id, function: fn, pins: { inputs: ['Tint'], outputs: ['Out'] } }),
    )
    await ok('material.connect', {
      path,
      from: { node: id, output: 0 },
      to: { output: 'emissive' },
    })
    expect(await ok('material.check', { path })).toMatchObject({ faults: [], cost: null })
    // The call is checked as the nodes of its function, beside the material's own parameters.
    expect(checked.kinds).toContain('constant')
    expect(checked.kinds).not.toContain('functionCall')
    expect(
      (
        await runAction('material.connect', {
          path: fn,
          from: { node: 'n1' },
          to: { output: 'emissive' },
        })
      ).ok,
    ).toBe(false)
    expect(
      (await runAction('material.addNode', { path, kind: 'functionCall', function: path })).ok,
    ).toBe(false)
  })

  it('refuses a paste that would make a function call itself, as adding that call is refused', async () => {
    await ok('material.create', { template: 'function', name: 'Glow', open: false })
    const fn = 'Materials/Glow.mtlx'
    await ok('material.create', { template: 'default', name: 'Lamp', open: false })
    const path = 'Materials/Lamp.mtlx'
    const { id = '' } = await answer('material.addNode', {
      path,
      kind: 'functionCall',
      function: fn,
    })
    await ok('material.copyNodes', { path, ids: [id] })
    const before = asset(fn)

    const pasted = await runAction('material.pasteNodes', { path: fn })

    expect(pasted.ok).toBe(false)
    expect(!pasted.ok && pasted.error).toBe('A function cannot call itself')
    expect(asset(fn)).toEqual(before)
    // Into any other graph, the call stands.
    expect((await runAction('material.pasteNodes', { path })).ok).toBe(true)
  })

  it('sets an instance’s property overrides and gives one back to the parent', async () => {
    await ok('material.create', { template: 'default', name: 'Base', open: false })
    const path = await pathOf('material.create', { parent: 'Materials/Base.mtlx', open: false })
    await ok('material.setProperties', { path, blendMode: 'masked' })
    expect(asset(path)).toMatchObject({ properties: { blendMode: 'masked' } })
    await ok('material.setProperties', { path, blendMode: null })
    expect(asset(path)).toMatchObject({ properties: {} })
    expect((await runAction('material.setProperties', { path, domain: 'lightFunction' })).ok).toBe(
      false,
    )
  })

  it('makes a mesh wear a file, and extracts its own material into one', async () => {
    await ok('material.create', { template: 'metal', name: 'Gold', open: false })
    await ok('material.assign', { actorId: box.id, path: 'Materials/Gold.mtlx' })
    const worn = () => useLevelStore.getState().level?.actors.find(one => one.id === box.id)
    expect(worn()).toMatchObject({ materialFile: 'Materials/Gold.mtlx' })
    undoLevel()
    expect(worn()).not.toHaveProperty('materialFile')
    const path = await pathOf('material.extract', { actorId: box.id })
    expect(path).toBe('Materials/Box.mtlx')
    expect(worn()).toMatchObject({ materialFile: path })
    expect(asset(path)).toMatchObject({ type: 'material', surface: { color: box.material.color } })
    expect((await runAction('material.assign', { actorId: box.id, path: 'Images/a.png' })).ok).toBe(
      false,
    )
  })

  it('keeps a post-process and a light function off a mesh: they draw on the image, or through a light', async () => {
    await ok('material.create', { template: 'postProcess', name: 'Grade', open: false })
    await ok('material.create', { template: 'lightFunction', name: 'Stripes', open: false })
    for (const path of ['Materials/Grade.mtlx', 'Materials/Stripes.mtlx']) {
      const refused = await runAction('material.assign', { actorId: box.id, path })
      expect(refused.ok, path).toBe(false)
    }
    expect(
      useLevelStore.getState().level?.actors.find(one => one.id === box.id),
    ).not.toHaveProperty('materialFile')
  })

  it('lists each file with its type, what it holds and whether a tab holds unsaved changes', async () => {
    await ok('material.create', { template: 'graph', name: 'Rock', open: false })
    await ok('material.create', { parent: 'Materials/Rock.mtlx', name: 'Moss', open: false })
    await ok('material.create', { template: 'function', name: 'Glow', open: false })
    await ok('material.setProperties', { path: 'Materials/Moss.mtlx', twoSided: true })
    const listed = z
      .object({ materials: z.array(z.record(z.string(), z.unknown())) })
      .parse(await ok('material.list', {}))
    const byPath = new Map(listed.materials.map(one => [one.path, one]))
    expect(byPath.get('Materials/Rock.mtlx')).toEqual({
      path: 'Materials/Rock.mtlx',
      type: 'material',
      domain: 'surface',
      graph: true,
      parameters: expect.any(Number),
      dirty: false,
    })
    expect(byPath.get('Materials/Moss.mtlx')).toEqual({
      path: 'Materials/Moss.mtlx',
      type: 'instance',
      parent: 'Materials/Rock.mtlx',
      overrides: 0,
      dirty: true,
    })
    expect(byPath.get('Materials/Glow.mtlx')).toMatchObject({ type: 'function', dirty: false })
  })

  it('answers the ids of what a graph edit made: a node, a reroute, a comment, pasted nodes', async () => {
    await ok('material.create', { template: 'graph', name: 'Rock', open: false })
    const path = 'Materials/Rock.mtlx'
    const nodes = () => {
      const held = asset(path)
      return held.type === 'material' ? (held.graph?.nodes ?? []) : []
    }
    const { id: node = '' } = await answer('material.addNode', { path, kind: 'constant' })
    expect(nodes().map(one => one.id)).toContain(node)
    await ok('material.connect', {
      path,
      from: { node, output: 0 },
      to: { output: 'emissive' },
    })
    const { id: reroute = '' } = await answer('material.insertReroute', {
      path,
      to: { output: 'emissive' },
      x: 0,
      y: 0,
    })
    expect(nodes()).toContainEqual(expect.objectContaining({ id: reroute, kind: 'reroute' }))
    const { id: comment = '' } = await answer('material.addComment', { path, x: 0, y: 0 })
    const held = asset(path)
    expect(held.type === 'material' ? held.graph?.comments : []).toContainEqual(
      expect.objectContaining({ id: comment }),
    )
    const copied = z
      .object({ clip: z.unknown() })
      .parse(await ok('material.copyNodes', { path, ids: [node] }))
    const pasted = z
      .object({ ids: z.array(z.string()) })
      .parse(await ok('material.pasteNodes', { path, clip: copied.clip }))
    expect(pasted.ids).toHaveLength(1)
    expect(nodes().map(one => one.id)).toContain(pasted.ids[0])
  })

  it('takes a base attribute away with null, and refuses a comment tint that is no colour', async () => {
    await ok('material.create', { template: 'default', name: 'Plain', open: false })
    const path = 'Materials/Plain.mtlx'
    await ok('material.setSurface', { path, patch: { emissive: '#ff0000', roughness: 0.2 } })
    await ok('material.setSurface', { path, patch: { emissive: null } })
    expect(asset(path)).toMatchObject({ surface: { roughness: 0.2 } })
    expect(asset(path)).not.toHaveProperty('surface.emissive')
    const { id = '' } = await answer('material.addComment', { path, x: 0, y: 0 })
    expect((await runAction('material.setComment', { path, id, color: 'red' })).ok).toBe(false)
    await ok('material.setComment', { path, id, color: '#00ff00' })
    const held = asset(path)
    expect(held.type === 'material' ? held.graph?.comments?.[0] : null).toMatchObject({
      color: '#00ff00',
    })
  })

  it('places a material’s maps in one step, refuses a mode that does not exist', async () => {
    await ok('material.create', { template: 'default', name: 'Placed', open: false })
    const path = 'Materials/Placed.mtlx'
    await ok('material.setSurface', {
      path,
      patch: { uvMode: 'world', tilesPerMetre: 2, uvOffsetU: 0.5, uvOffsetV: 0.25, uvRotation: 30 },
    })
    expect(asset(path)).toMatchObject({
      surface: {
        uvMode: 'world',
        tilesPerMetre: 2,
        uvOffsetU: 0.5,
        uvOffsetV: 0.25,
        uvRotation: 30,
      },
    })
    expect((await runAction('material.setSurface', { path, patch: { uvMode: 'tiled' } })).ok).toBe(
      false,
    )

    await ok('material.setSurface', { path, patch: { uvRotation: null } })
    expect(asset(path)).not.toHaveProperty('surface.uvRotation')
  })

  it('aligns the nodes of the starter graph a plain material is drawn as, in one step', async () => {
    await ok('material.create', { template: 'default', name: 'Bare', open: false })
    const path = 'Materials/Bare.mtlx'
    const ys = () =>
      asMaterialFile(asset(path)).graph?.nodes.map(node => ({ id: node.id, y: node.y }))
    await ok('material.alignNodes', { path, ids: ['n1', 'n2', 'n3'], how: 'top' })
    expect(ys()).toEqual([
      { id: 'n1', y: 40 },
      { id: 'n2', y: 40 },
      { id: 'n3', y: 40 },
    ])
    // One step: undone, the material is as it was, without a graph.
    await ok('material.undo', { path })
    expect(asset(path)).not.toHaveProperty('graph')
    // Spreading needs three nodes, and says so.
    const refused = await runAction('material.alignNodes', {
      path,
      ids: ['n1', 'n2'],
      how: 'distributeV',
    })
    expect(refused.ok ? '' : refused.error).toMatch(/3/)
  })

  it('aligns a function’s graph, which has no material node to move', async () => {
    await ok('material.create', { template: 'function', name: 'Glow', open: false })
    const path = 'Materials/Glow.mtlx'
    const held = asset(path)
    const ids = held.type === 'function' ? held.graph.nodes.map(node => node.id) : []
    expect(ids.length).toBeGreaterThan(1)
    await ok('material.alignNodes', { path, ids: [...ids, '@result'], how: 'top' })
    const after = asset(path)
    if (after.type !== 'function') throw new Error('Still a function')
    expect(new Set(after.graph.nodes.map(node => node.y)).size).toBe(1)
    expect(after.graph.outputs).toEqual({})
    expect(after.graph).not.toHaveProperty('result')
  })

  it('refuses a new material under a name already taken, and numbers one made without a name', async () => {
    await ok('material.create', { template: 'default', name: 'Rock', open: false })
    expect(
      (await runAction('material.create', { template: 'default', name: 'Rock', open: false })).ok,
    ).toBe(false)
    const first = await pathOf('material.create', { template: 'default', open: false })
    const second = await pathOf('material.create', { template: 'default', open: false })
    expect(first).not.toBe(second)
    expect(second.startsWith('Materials/')).toBe(true)
  })

  it('pastes what material.copyNodes keeps, into this graph or another, until told otherwise', async () => {
    const one = await pathOf('material.create', { template: 'default', name: 'One', open: false })
    const two = await pathOf('material.create', { template: 'default', name: 'Two', open: false })
    await expect(ok('material.pasteNodes', { path: two })).rejects.toThrow(/copied/i)

    await ok('material.copyNodes', { path: one, ids: ['n1'] })
    const pasted = z.object({ ids: z.array(z.string()) })
    const { ids } = pasted.parse(await ok('material.pasteNodes', { path: two }))
    const made = asMaterialFile(asset(two)).graph?.nodes.find(node => node.id === ids[0])
    expect(made?.kind).toBe('vectorParameter')
  })

  it('duplicates nodes beside themselves, keeping what was copied', async () => {
    const path = await pathOf('material.create', { template: 'default', open: false })
    await ok('material.copyNodes', { path, ids: ['n1'] })
    const clip = useGraphClipboard.getState().clip

    const { ids } = z
      .object({ ids: z.array(z.string()) })
      .parse(await ok('material.duplicateNodes', { path, ids: ['n2'], dx: 10, dy: 20 }))

    const nodes = asMaterialFile(asset(path)).graph?.nodes ?? []
    const original = nodes.find(node => node.id === 'n2')
    const copy = nodes.find(node => node.id === ids[0])
    expect(copy?.kind).toBe(original?.kind)
    expect({ x: copy?.x, y: copy?.y }).toEqual({
      x: (original?.x ?? 0) + 10,
      y: (original?.y ?? 0) + 20,
    })
    expect(useGraphClipboard.getState().clip).toBe(clip)
  })
})
