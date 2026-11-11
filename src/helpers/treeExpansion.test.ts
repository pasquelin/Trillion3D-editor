// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { act, renderHook } from '@/testing/library-fixtures'
import { foldTreeBranch, matchesAndAncestors, useSearchFolds } from './treeExpansion'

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

describe('useSearchFolds', () => {
  const opened = new Set(['parent', 'child'])
  const byHand = new Set<string>()

  // Each fold lands on the folds as they stand: one read at the render lost the first of two.
  it('folds two branches the search opened in one batch, neither lost', () => {
    const { result } = renderHook(() => useSearchFolds('leaf', opened, byHand))

    act(() => {
      result.current.toggleOpened('parent')
      result.current.toggleOpened('child')
    })

    expect([...result.current.expandedIds]).toEqual([])
  })

  it('shuts every branch it opened, and shows them again', () => {
    const { result } = renderHook(() => useSearchFolds('leaf', opened, byHand))

    act(() => result.current.shutAll(true))
    expect([...result.current.expandedIds]).toEqual([])

    act(() => result.current.reopen(['child']))
    expect([...result.current.expandedIds]).toEqual(['child'])
  })
})
