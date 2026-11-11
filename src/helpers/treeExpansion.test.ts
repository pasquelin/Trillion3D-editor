import { describe, expect, it } from 'vitest'
import { foldTreeBranch, matchesAndAncestors } from './treeExpansion'

const nodes = [
  { id: 'parent', parentId: null },
  { id: 'child', parentId: 'parent' },
  { id: 'leaf', parentId: 'child' },
  { id: 'beside', parentId: null },
]

describe('foldTreeBranch', () => {
  it('closes the parent and every open descendant, but no neighbouring branch', () => {
    expect(foldTreeBranch(nodes, new Set(['parent', 'child', 'leaf', 'beside']), 'parent')).toEqual(
      new Set(['beside']),
    )
  })

  // The Content Browser's project row is `FOLDER_ROOT`, the empty string: folding it left the
  // folders open beneath it, and reopening it revived them.
  it('folds the open branches under a root whose id is the empty string', () => {
    const project = [
      { id: '', parentId: null },
      { id: 'Models', parentId: '' },
      { id: 'Models/Hero', parentId: 'Models' },
    ]
    expect(foldTreeBranch(project, new Set(['', 'Models', 'Models/Hero']), '')).toEqual(new Set())
  })
})

describe('matchesAndAncestors', () => {
  it('keeps each match and every node above it, never one beside nor below', () => {
    const { matched, above } = matchesAndAncestors(nodes, node => node.id === 'leaf')

    expect(matched).toEqual(new Set(['leaf']))
    expect(above).toEqual(new Set(['child', 'parent']))
  })

  it('keeps a match without what it holds, and nothing above a root', () => {
    expect(matchesAndAncestors(nodes, node => node.id === 'parent')).toEqual({
      matched: new Set(['parent']),
      above: new Set(),
    })
  })
})
