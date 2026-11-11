import { useMemo, useState } from 'react'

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

/**
 * The branches a tree shows open: those open by hand (`expanded`) and, while the search `term`
 * stands, those above a match (`opened`, `matchesAndAncestors`'s `above`) — a match inside a folded
 * branch is seen, as a pro editor's outliner shows it, its fold left as it is once the search is
 * cleared. A branch the search opened folds by hand in the view alone, for as long as that search
 * stands: `toggleOpened` answers whether it took the click, one it leaves being the tree's own
 * fold. The Outliner's, the Layers panel's.
 */
export function useSearchFolds(
  term: string,
  opened: ReadonlySet<string> | null,
  expanded: ReadonlySet<string>,
): { expandedIds: ReadonlySet<string>; toggleOpened: (id: string) => boolean } {
  const [searchShut, setSearchShut] = useState({ term: '', ids: NONE_SHUT })
  const shut = searchShut.term === term ? searchShut.ids : NONE_SHUT
  const expandedIds = useMemo(
    () => (opened ? new Set([...expanded, ...opened].filter(id => !shut.has(id))) : expanded),
    [expanded, opened, shut],
  )
  const toggleOpened = (id: string): boolean => {
    if (!opened?.has(id)) return false
    const ids = new Set(shut)
    if (!ids.delete(id)) ids.add(id)
    setSearchShut({ term, ids })
    return true
  }
  return { expandedIds, toggleOpened }
}
