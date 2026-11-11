import { useEffect, useRef, type RefObject } from 'react'
import { flattenTree } from '@/components/Tree'
import type { TreeNode } from '@/components/treeTypes'
import { useLatest } from '@/hooks/useLatest'
import { useRowHeight } from '@/hooks/useRowHeight'
import { useLevelStore } from '@/stores/level'

/** The CSS highlight the search paints (`::highlight(outliner-search)`, `styles/editor.css`). */
const SEARCH_HIGHLIGHT = 'outliner-search'

/**
 * Where the name of a row starts: the first words of its title, ahead of any suffix. Read in the
 * DOM because the row is AI Desktop Studio's `Row`, whose title is a plain string.
 */
function nameTextOf(row: Element): Text | null {
  const title = row.querySelector('p')
  if (!title) return null
  const found = document.createTreeWalker(title, NodeFilter.SHOW_TEXT).nextNode()
  return found instanceof Text ? found : null
}

/**
 * The search highlight: the words typed are lit in every name they were found in. Painted
 * with the CSS Custom Highlight API, over the rows as drawn, so the studio's `Row` stays its own;
 * painted again whenever the virtual list draws other rows.
 */
export function useSearchHighlight(
  holder: RefObject<HTMLElement | null>,
  term: string,
  language: string,
): void {
  useEffect(() => {
    const box = holder.current
    if (!box || term === '' || typeof Highlight === 'undefined') return
    const wanted = term.toLocaleLowerCase(language)
    const paint = () => {
      const ranges: Range[] = []
      for (const row of box.querySelectorAll('[role="treeitem"]')) {
        const text = nameTextOf(row)
        const at = text?.data.toLocaleLowerCase(language).indexOf(wanted) ?? -1
        if (!text || at < 0) continue
        const range = document.createRange()
        range.setStart(text, at)
        range.setEnd(text, Math.min(text.length, at + wanted.length))
        ranges.push(range)
      }
      CSS.highlights.set(SEARCH_HIGHLIGHT, new Highlight(...ranges))
    }
    paint()
    const observer = new MutationObserver(paint)
    observer.observe(box, { childList: true, subtree: true, characterData: true })
    return () => {
      observer.disconnect()
      CSS.highlights.delete(SEARCH_HIGHLIGHT)
    }
  }, [holder, term, language])
}

/**
 * The Outliner frames the selection on every pick: the branches above the actor just chosen
 * open, and the list scrolls until its row is in sight. On a change of
 * the chosen actor only — a fold or a scroll of the hand's own is never undone. `expanded` is what
 * the tree draws open, `open` what opens branches in it, a search's folds included.
 */
export function useOutlinerJump(
  holder: RefObject<HTMLElement | null>,
  shown: readonly TreeNode[],
  expanded: ReadonlySet<string>,
  open: (ids: readonly string[]) => void,
): void {
  const anchor = useLevelStore(state => state.selection.at(-1) ?? null)
  const rowPixels = useRowHeight('control')
  const seen = useLatest({ shown, expanded, open })
  /** The actor whose row is still to be brought into sight, once its branches are open. */
  const pending = useRef<string | null>(null)

  useEffect(() => {
    pending.current = anchor
    if (!anchor) return
    const { shown: nodes, expanded: drawn, open: opening } = seen.current
    const parents = new Map(nodes.map(node => [node.id, node.parentId]))
    const above: string[] = []
    for (let at = parents.get(anchor); at; at = parents.get(at)) above.push(at)
    if (above.some(id => !drawn.has(id))) opening(above)
  }, [anchor, seen])

  useEffect(() => {
    const wanted = pending.current
    const box = holder.current
    if (!wanted || !box) return
    const at = flattenTree(shown, expanded).findIndex(row => row.node.id === wanted)
    if (at < 0) return
    // Brought into sight once: a later fold must not scroll back to it.
    pending.current = null
    const scroller = box.querySelector('.overflow-auto')
    if (!(scroller instanceof HTMLElement)) return
    // The list alone scrolls, and only up or down: `scrollIntoView` would also scroll every panel
    // around it, sideways included, where nothing is meant to scroll.
    const drawn = box.querySelector(`[data-row="${at}"]`)
    if (!drawn) {
      scroller.scrollTop = at * rowPixels - scroller.clientHeight / 2
      return
    }
    const row = drawn.getBoundingClientRect()
    const view = scroller.getBoundingClientRect()
    if (row.top < view.top) scroller.scrollTop -= view.top - row.top
    else if (row.bottom > view.bottom) scroller.scrollTop += row.bottom - view.bottom
  }, [holder, shown, expanded, rowPixels, anchor])
}
