import { describe, expect, it } from 'vitest'
import { foldTreeBranch } from './treeExpansion'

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
