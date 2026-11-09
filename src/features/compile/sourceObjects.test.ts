// @vitest-environment jsdom
// The list comes with the compile jobs, whose bridge client reads the page's address.
import type { CompiledNode } from 'trillion3d'
import { describe, expect, it } from 'vitest'
import { objectKeyOf, publishedObjects } from './sourceObjects'

/** A node as the list gives it, with nothing the objects read beyond its place and mesh. */
const node = (index: number, name: string | null, parent: number | null, mesh: boolean) =>
  ({
    index,
    name,
    parent,
    mesh,
    meshName: null,
    materials: [],
    extras: null,
    settings: null,
  }) satisfies CompiledNode

/** A list as `listNodesInBrowser` answers it: a node no root reaches is in it, unpublished. */
const LIST = {
  nodes: [
    node(0, 'House', null, false),
    node(1, 'Wall', 0, true),
    node(2, 'Lost', null, true),
    node(3, null, null, true),
    node(4, 'Wall', 0, true),
    node(5, 'Door', 4, true),
  ],
  roots: [3, 0],
}

describe("a source's objects", () => {
  it('are what the roots reach, each parent before its children, namesakes counted', () => {
    expect(publishedObjects(LIST).map(node => [node.index, node.namesakes])).toEqual([
      [3, 1],
      [0, 1],
      [1, 2],
      [4, 2],
      [5, 1],
    ])
  })

  it('are named by their own name, else by their rank', () => {
    const keys = publishedObjects(LIST).map(objectKeyOf)
    expect(keys).toEqual([
      { index: 3 },
      { node: 'House' },
      { index: 1 },
      { index: 4 },
      { node: 'Door' },
    ])
  })
})
