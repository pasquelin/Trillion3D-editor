import { describe, expect, it } from 'vitest'
import type { Actor } from '@/model/level'
import { arm, car } from '@/testing/gltfModel-fixtures'
import type { GeometryBlock } from './geometryBlocks'
import { readModelScene } from './gltfScene'

const read = (bytes: Uint8Array) => {
  const held: GeometryBlock[] = []
  const actors = readModelScene(bytes, 'Models/Car.glb', block => {
    held.push(block)
    return `g${held.length}`
  })
  return { actors, held }
}

const named = (actors: Actor[], name: string) => {
  const actor = actors.find(one => one.name === name)
  if (!actor) throw new Error(`no ${name}`)
  return actor
}

describe('a model read as a scene', () => {
  it('holds a group per node of several materials, a mesh per material under it', () => {
    const { actors } = read(car())
    const body = named(actors, 'Car')
    expect(body.kind).toBe('group')
    const paint = named(actors, 'Paint')
    const tyre = named(actors, 'Tyre')
    expect([paint.parentId, tyre.parentId]).toEqual([body.id, body.id])
    expect(paint.kind === 'mesh' && paint.materialShare).toBe('0')
    expect(tyre.kind === 'mesh' && tyre.materialShare).toBe('1')
  })

  it('wears each material as the file describes it, its colour in sRGB', () => {
    const { actors } = read(car())
    const paint = named(actors, 'Paint')
    const tyre = named(actors, 'Tyre')
    if (paint.kind !== 'mesh' || tyre.kind !== 'mesh') throw new Error('not meshes')
    expect(paint.material).toMatchObject({ color: '#bcbcbc', metalness: 1, roughness: 1 })
    expect(tyre.material).toMatchObject({ color: '#ffffff', metalness: 0, roughness: 0.25 })
  })

  it('keeps each node where it stands, and names one drawing one mesh after the node', () => {
    const { actors } = read(car())
    const wheel = named(actors, 'Wheel')
    expect(wheel.kind).toBe('mesh')
    expect(wheel.transform.position).toEqual([1, 2, 3])
    expect(wheel.transform.rotation).toEqual([0, 90, 0])
    expect(named(actors, 'Rim').transform.scale).toEqual([2, 2, 2])
  })

  it('draws a mesh two nodes share from one geometry, its size the box around it', () => {
    const { actors, held } = read(car())
    const wheels = [named(actors, 'Wheel'), named(actors, 'Rim')]
    expect(wheels.map(one => one.kind === 'mesh' && one.geometry)).toEqual(['g3', 'g3'])
    expect(held).toHaveLength(3)
    const paint = named(actors, 'Paint')
    expect(paint.kind === 'mesh' && paint.size).toEqual({ width: 2, height: 1, depth: 0.001 })
  })

  it('names a root the file leaves unnamed after its mesh, else after the model', () => {
    const meshed = read(car({ nodes: [{ mesh: 0, translation: [1, 0, 0] }] })).actors
    expect(meshed.map(actor => actor.name)).toEqual(['Body', 'Paint', 'Tyre'])
    const bare = read(car({ nodes: [{ children: [1], translation: [1, 0, 0] }, { mesh: 1 }] }))
    expect(bare.actors.map(actor => actor.name)).toEqual(['Car', 'Rim'])
  })

  // Under the model's own row, a root wrapping everything in place would name it twice.
  it('leaves out a lone root that places nothing, its children the roots', () => {
    const { actors } = read(car({ nodes: [{ name: 'Root', children: [1] }, { mesh: 1 }] }))
    expect(actors.map(actor => [actor.name, actor.parentId])).toEqual([['Rim', null]])
  })

  it("reads a skin's joints as bones, and the mesh it bends naming them", () => {
    const { actors, held } = read(arm())
    const upper = named(actors, 'Upper')
    const lower = named(actors, 'Lower')
    const skin = named(actors, 'Skin')
    expect([upper.kind, lower.kind, lower.parentId]).toEqual(['bone', 'bone', upper.id])
    if (skin.kind !== 'mesh') throw new Error('the skin is a mesh')
    expect(skin.skin?.joints).toEqual([upper.id, lower.id])
    expect(skin.skin?.inverseBind.slice(28, 32)).toEqual([0, -1, 0, 1])
    expect(Array.from(held[0]?.joints ?? [])).toEqual([0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0])
    expect(Array.from(held[0]?.weights?.slice(4, 8) ?? [])).toEqual([0.5, 0.5, 0, 0])
  })

  it('tells the node each actor was read from, what the animations name it by', () => {
    const nodes = new Map<string, number>()
    const actors = readModelScene(
      arm(),
      'Models/Arm.glb',
      () => 'g',
      (id, node) => nodes.set(id, node),
    )
    expect(nodes.get(named(actors, 'Lower').id)).toBe(2)
  })

  it('refuses meshes it cannot unpack, saying how to open the model', () => {
    expect(() => read(car({ extensionsUsed: ['KHR_draco_mesh_compression'] }))).toThrow(
      /without mesh compression/,
    )
  })
})
