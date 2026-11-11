import { useCallback, useMemo, useState } from 'react'
import { sameMembers } from '@shared/collections'
import { useLatest } from '@/hooks/useLatest'

export type ParentNode = { id: string; parentId: string | null }

/**
 * Closes one branch completely. Reopening its root therefore never revives folders that were
 * open below it — the project-tree behaviour shared by the Explorer and Scene outliners.
 */
export function foldTreeBranch(
  nodes: readonly ParentNode[],
  expandedIds: ReadonlySet<string>,
  rootId: string,
): ReadonlySet<string> {
  const next = new Set(expandedIds)
  next.delete(rootId)
  const parentById = new Map(nodes.map(node => [node.id, node.parentId]))
  // Only a missing parent ends the walk: `''` is an id like any other, the Content Browser's
  // project row (`FOLDER_ROOT`).
  const parentOf = (id: string): string | null => parentById.get(id) ?? null

  for (const candidate of next) {
    const visited = new Set<string>()
    for (let parent = parentOf(candidate); parent !== null; parent = parentOf(parent)) {
      if (parent === rootId) {
        next.delete(candidate)
        break
      }
      // Malformed input must not turn a folding gesture into an infinite walk.
      if (visited.has(parent)) break
      visited.add(parent)
    }
  }

  return next
}

/**
 * What a search of a tree keeps: the nodes `matches` accepts, and every node above one of them
 * (`above`), so a match is seen in its place — the Outliner's search, the Layers panel's. Each
 * ancestor walked once: one already kept has every node above it kept too.
 */
export function matchesAndAncestors<T extends ParentNode>(
  nodes: readonly T[],
  matches: (node: T) => boolean,
): { matched: Set<string>; above: Set<string> } {
  const parentById = new Map(nodes.map(node => [node.id, node.parentId]))
  const matched = new Set<string>()
  const above = new Set<string>()
  for (const node of nodes) {
    if (!matches(node)) continue
    matched.add(node.id)
    for (let up = node.parentId; up !== null && !above.has(up); up = parentById.get(up) ?? null)
      above.add(up)
  }
  return { matched, above }
}

/** No branch folded by hand during a search. */
const NONE_SHUT: ReadonlySet<string> = new Set()

/** The branches folded by hand during the search `term`, in the view alone. */
type SearchShut = { term: string; ids: ReadonlySet<string> }

/**
 * `shut` with `change` made to the branches the search `term` folded — itself when nothing changes,
 * so that nothing is drawn again.
 */
function shutWith(shut: SearchShut, term: string, change: (ids: Set<string>) => void): SearchShut {
  const now = shut.term === term ? shut.ids : NONE_SHUT
  const ids = new Set(now)
  change(ids)
  return sameMembers(ids, now) ? shut : { term, ids }
}

/** How a tree changes the folds it keeps of its own: the Outliner's, a picture's stack. */
export type TreeFolds = {
  open: (ids: readonly string[]) => void
  fold: (id: string) => void
  /** Every branch opened, or every one folded. */
  all: (open: boolean) => void
}

/** The folds a tree draws while a search may stand, and what changes them (`useSearchFolds`). */
type SearchFolds = {
  /** The branches shown open: what the tree draws, and what tells whether any is. */
  expandedIds: ReadonlySet<string>
  /** A branch's arrow: a branch the search opened folds in the view alone, any other by hand. */
  toggle: (id: string) => void
  /** `ids` shown open, a search's fold of them let go: a drop, the row of a pick. */
  open: (ids: readonly string[]) => void
  /** Every branch opened or folded, the search's included: Collapse all, Expand all. */
  setAll: (open: boolean) => void
}

/**
 * The branches a tree shows open: those its own folds open (`expanded`, changed by `folds`) and,
 * while the search `term` stands, those above a match (`opened`, `matchesAndAncestors`'s `above`)
 * — a match inside a folded branch is seen, as a pro editor's outliner shows it, its fold left as it
 * is once the search is cleared. A branch the search opened folds by hand in the view alone, for as
 * long as that search stands; a change of the tree's own folds of it, made anywhere — Collapse all,
 * a pick that reveals its row, an agent's fold —, is shown as made. Its changes are stable, each made
 * off the folds as they stand when it lands: two in one batch both count. The Outliner's, the Layers
 * panel's.
 */
export function useSearchFolds(
  term: string,
  opened: ReadonlySet<string> | null,
  expanded: ReadonlySet<string>,
  folds: TreeFolds,
): SearchFolds {
  const [searchShut, setSearchShut] = useState<SearchShut>({ term: '', ids: NONE_SHUT })
  // The tree's own folds as last drawn, kept while their members stay — a drag that rewrites a
  // picture's stack every frame hands a new set each time: a branch the search opened that they
  // open or fold since shows so, its fold in the view let go or taken.
  const [seen, setSeen] = useState(expanded)
  if (seen !== expanded && !sameMembers(seen, expanded)) {
    setSeen(expanded)
    if (opened)
      setSearchShut(shut =>
        shutWith(shut, term, ids => {
          for (const id of opened)
            if (seen.has(id) !== expanded.has(id)) {
              if (expanded.has(id)) ids.delete(id)
              else ids.add(id)
            }
        }),
      )
  }
  const shut = searchShut.term === term ? searchShut.ids : NONE_SHUT
  const expandedIds = useMemo(
    () => (opened ? new Set([...seen, ...opened].filter(id => !shut.has(id))) : seen),
    [seen, opened, shut],
  )
  const latest = useLatest({ term, opened, expanded: seen, folds })
  /** `change` made to the branches this search shut, as they stand: none while no search stands. */
  const shutting = useCallback(
    (change: (ids: Set<string>, opened: ReadonlySet<string>) => void): void => {
      const { term: now, opened: open } = latest.current
      if (open) setSearchShut(current => shutWith(current, now, ids => change(ids, open)))
    },
    [latest],
  )
  const toggle = useCallback(
    (id: string): void => {
      const { opened: open, expanded: own, folds: tree } = latest.current
      if (open?.has(id))
        shutting(ids => {
          if (!ids.delete(id)) ids.add(id)
        })
      else if (own.has(id)) tree.fold(id)
      else tree.open([id])
    },
    [latest, shutting],
  )
  const open = useCallback(
    (ids: readonly string[]): void => {
      latest.current.folds.open(ids)
      shutting(shutIds => {
        for (const id of ids) shutIds.delete(id)
      })
    },
    [latest, shutting],
  )
  const setAll = useCallback(
    (wanted: boolean): void => {
      latest.current.folds.all(wanted)
      shutting((ids, searched) => {
        ids.clear()
        if (!wanted) for (const id of searched) ids.add(id)
      })
    },
    [latest, shutting],
  )
  return { expandedIds, toggle, open, setAll }
}
