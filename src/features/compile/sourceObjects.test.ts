// @vitest-environment jsdom
// The list comes with the compile jobs, whose bridge client reads the page's address.
import { describe, expect, it } from 'vitest'
import { objectKeyOf, publishedObjects } from './sourceObjects'

/** A list as `listNodesInBrowser` answers it: a node no root reaches is in it, unpublished. */
const LIST = {
  nodes: [
    { index: 0, name: 'House', parent: null, mesh: false },
    { index: 1, name: 'Wall', parent: 0, mesh: true },
    { index: 2, name: 'Lost', parent: null, mesh: true },
    { index: 3, name: null, parent: null, mesh: true },
    { index: 4, name: 'Wall', parent: 0, mesh: true },
    { index: 5, name: 'Door', parent: 4, mesh: true },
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
