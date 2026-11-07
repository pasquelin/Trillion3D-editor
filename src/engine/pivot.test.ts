import type { Object3D } from 'trillion3d'
import { describe, expect, it } from 'vitest'
import { ACTOR_ID } from '@/runtime/build'
import { testEngine } from '@/testing/engine-fixtures'
import { carry, centreOf, placePivot, release, transformOf } from './pivot'

const { Object3D: Node, Vector3 } = testEngine

function node(id: string, x: number, y = 0, z = 0): Object3D {
  const object = new Node()
  object.name = id
  object.position.set(x, y, z)
  return object
}

function sceneOf(...objects: Object3D[]): Object3D {
  const scene = new Node()
  scene.add(...objects)
  return scene
}

describe('centreOf', () => {
  it('averages where the objects stand', () => {
    const centre = centreOf([node('a', 0), node('b', 4)], new Vector3())
    expect(centre.x).toBeCloseTo(2)
  })

  it('is the origin for an empty selection rather than a NaN', () => {
    expect(centreOf([], new Vector3()).toArray()).toEqual([0, 0, 0])
  })
})

describe('placePivot', () => {
  it('sits at the centre of the selection', () => {
    const pivot = new Node()
    placePivot(pivot, [node('a', 0), node('b', 6)])

    expect(pivot.position.x).toBeCloseTo(3)
  })

  it('comes back square with the world, whatever the last drag left it at', () => {
    const pivot = new Node()
    pivot.rotation.set(1, 1, 1)
    pivot.scale.set(3, 3, 3)

    placePivot(pivot, [node('a', 0)])

    expect(pivot.rotation.toArray().slice(0, 3)).toEqual([0, 0, 0])
    expect(pivot.scale.toArray()).toEqual([1, 1, 1])
  })

  // Without this the local-frame toggle would light up over a group and change nothing.
  it('takes the anchor’s orientation when one is given', () => {
    const anchor = node('b', 4)
    anchor.rotation.y = Math.PI / 4
    const pivot = new Node()

    placePivot(pivot, [node('a', 0), anchor], anchor)

    expect(pivot.rotation.y).toBeCloseTo(Math.PI / 4)
    expect(pivot.position.x).toBeCloseTo(2)
  })

  it('still scales to one, so a turned anchor never stretches the group', () => {
    const anchor = node('b', 0)
    anchor.scale.set(4, 4, 4)
    const pivot = new Node()

    placePivot(pivot, [anchor], anchor)

    expect(pivot.scale.toArray()).toEqual([1, 1, 1])
  })
})

describe('carry and release', () => {
  it('moves every carried node by what the pivot was moved by', () => {
    const [a, b] = [node('a', 0), node('b', 4)]
    const pivot = new Node()
    const scene = sceneOf(a, b, pivot)

    placePivot(pivot, [a, b])
    carry(pivot, [a, b], scene)
    pivot.position.x += 10

    const moves = release(pivot, scene)
    expect(moves?.map(move => move.id)).toEqual(['a', 'b'])
    expect(moves?.[0]?.transform.position[0]).toBeCloseTo(10)
    expect(moves?.[1]?.transform.position[0]).toBeCloseTo(14)
  })

  it('turns the group around its centre rather than around each node', () => {
    const [a, b] = [node('a', -2), node('b', 2)]
    const pivot = new Node()
    const scene = sceneOf(a, b, pivot)

    placePivot(pivot, [a, b])
    carry(pivot, [a, b], scene)
    // A half turn about Y: the two nodes swap sides, and the centre does not move.
    pivot.rotation.y = Math.PI

    const moves = release(pivot, scene)
    expect(moves?.[0]?.transform.position[0]).toBeCloseTo(2)
    expect(moves?.[1]?.transform.position[0]).toBeCloseTo(-2)
  })

  it('hands every node back to the scene, so nothing stays parented to the pivot', () => {
    const a = node('a', 0)
    const pivot = new Node()
    const scene = sceneOf(a, pivot)

    carry(pivot, [a], scene)
    expect(a.parent).toBe(pivot)

    release(pivot, scene)
    expect(a.parent).toBe(scene)
    expect(pivot.children).toEqual([])
  })

  // A group's child read in the scene's frame would carry the group's placement twice.
  it('hands a node back under its own parent and reads it in that frame', () => {
    const group = node('g', 5)
    const child = node('c', 1)
    group.add(child)
    const pivot = new Node()
    const scene = sceneOf(group, pivot)

    placePivot(pivot, [child])
    carry(pivot, [child], scene)
    pivot.position.x += 2

    const moves = release(pivot, scene, id => (id === 'c' ? group : scene))
    expect(child.parent).toBe(group)
    expect(moves?.[0]?.transform.position[0]).toBeCloseTo(3)
  })

  // The editor names an object after its actor, and keeps the id beside it.
  it('reports each move under the id of the actor the object stands for', () => {
    const a = node('Crate', 0)
    a.userData[ACTOR_ID] = 'actor-1'
    const pivot = new Node()
    const scene = sceneOf(a, pivot)

    carry(pivot, [a], scene)

    expect(release(pivot, scene)?.map(move => move.id)).toEqual(['actor-1'])
  })

  // A node deleted mid-drag is detached from the pivot; handing it back would resurrect it.
  it('reports only what the pivot is still carrying', () => {
    const [a, b] = [node('a', 0), node('b', 4)]
    const pivot = new Node()
    const scene = sceneOf(a, b, pivot)

    carry(pivot, [a, b], scene)
    b.removeFromParent()

    expect(release(pivot, scene)?.map(move => move.id)).toEqual(['a'])
    expect(b.parent).toBeNull()
  })

  it('reports nothing when the pivot carries nothing', () => {
    const pivot = new Node()
    expect(release(pivot, sceneOf(pivot))).toBeNull()
  })
})

describe('transformOf', () => {
  it('reads the three parts a level stores, turns in degrees', () => {
    const object = node('a', 1, 2, 3)
    object.rotation.set(0, Math.PI / 2, 0)
    object.scale.set(2, 3, 4)

    expect(transformOf(object)).toEqual({
      position: [1, 2, 3],
      rotation: [0, 90, 0],
      scale: [2, 3, 4],
    })
  })
})
