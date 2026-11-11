// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import { act, renderHook } from '@/testing/library-fixtures'
import {
  foldTreeBranch,
  matchesAndAncestors,
  useSearchFolds,
  type TreeFolds,
} from './treeExpansion'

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
  /** What the tree was asked of its own folds. */
  const asked: string[] = []
  const folds: TreeFolds = {
    open: ids => asked.push(`open ${ids.join()}`),
    fold: id => asked.push(`fold ${id}`),
    all: open => asked.push(`all ${open}`),
  }
  beforeEach(() => {
    asked.length = 0
  })

  // Each fold lands on the folds as they stand: one read at the render lost the first of two.
  it('folds two branches the search opened in one batch, in the view alone, neither lost', () => {
    const { result } = renderHook(() => useSearchFolds('leaf', opened, byHand, folds))

    act(() => {
      result.current.toggle('parent')
      result.current.toggle('child')
    })

    expect([...result.current.expandedIds]).toEqual([])
    expect(asked).toEqual([])
  })

  it('folds every branch, those the search opened too, and opens one again for a drop', () => {
    const { result } = renderHook(() => useSearchFolds('leaf', opened, byHand, folds))

    act(() => result.current.setAll(false))
    expect([...result.current.expandedIds]).toEqual([])

    act(() => result.current.open(['child']))
    expect([...result.current.expandedIds]).toEqual(['child'])
    expect(asked).toEqual(['all false', 'open child'])
  })

  // An agent's fold, a pick revealing its row: the tree's own folds changed elsewhere.
  it('shows a branch it opened as the tree’s own folds change it, wherever they change', () => {
    const { result, rerender } = renderHook(
      ({ own }: { own: ReadonlySet<string> }) => useSearchFolds('leaf', opened, own, folds),
      { initialProps: { own: new Set(['parent']) } },
    )

    rerender({ own: new Set() })
    expect([...result.current.expandedIds]).toEqual(['child'])

    rerender({ own: new Set(['parent']) })
    expect([...result.current.expandedIds]).toEqual(['parent', 'child'])
  })
})
