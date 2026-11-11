// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { useState } from 'react'
import { describe, expect, it } from 'vitest'
import { useFoldOrder } from '@/hooks/useFoldOrder'
import { i18n } from '@/i18n/i18n'
import { act, fireEvent, render, screen } from '@/testing/library-fixtures'
import { useTreeFolds } from '@/stores/treeFolds'
import { PanelFoldButton } from './TreeFoldButton'

const t = (key: string) => i18n.t(key)

/** A tree of the folder list, open or not, with a branch or none, which hears its orders. */
function Tree({ open: opened = true, branches = true }: { open?: boolean; branches?: boolean }) {
  const [open, setOpen] = useState(opened)
  useFoldOrder('explorer', { branches, open: branches && open }, setOpen)
  return <p>{open ? 'open' : 'folded'}</p>
}

const button = (name: string) => screen.getByRole('button', { name: t(name) })
const greyed = (name: string) => button(name).getAttribute('aria-disabled') === 'true'
const tip = (name: string) => button(name).getAttribute('data-tooltip-content') ?? ''

describe('a panel’s fold button', () => {
  // With no tree drawn it read « Unfold everything », lit, and its click was lost: orders are
  // never played to a tree that comes later.
  it('greys while no tree is drawn to hear it, saying why, and lights with one', () => {
    const { rerender } = render(<PanelFoldButton panel="explorer" absent="No project" />)
    expect(greyed('inspector.unfoldAll')).toBe(true)
    expect(tip('inspector.unfoldAll')).toContain('No project')
    fireEvent.click(button('inspector.unfoldAll'))
    expect(useTreeFolds.getState().explorer.stamp).toBe(0)

    rerender(
      <>
        <PanelFoldButton panel="explorer" absent="No project" />
        <Tree />
      </>,
    )
    expect(greyed('inspector.foldAll')).toBe(false)
    // What it folds, named: the panel's own rows.
    expect(tip('inspector.foldAll')).toContain(t('inspector.foldFoldersHint'))
    act(() => fireEvent.click(button('inspector.foldAll')))
    expect(screen.queryByText('folded')).not.toBeNull()
  })

  // A list with nothing that folds left the button lit, its click doing nothing.
  it('greys over trees with no branch, saying nothing folds there', () => {
    render(
      <>
        <PanelFoldButton panel="explorer" />
        <Tree branches={false} />
      </>,
    )
    expect(greyed('inspector.unfoldAll')).toBe(true)
    expect(tip('inspector.unfoldAll')).toContain(t('inspector.nothingFoldsFolders'))
  })

  // One tree going said « nothing open » for every tree of the panel: the button offered to
  // unfold over open branches, and its click opened them instead of folding.
  it('follows the trees still drawn when one of them goes', () => {
    const { rerender } = render(
      <>
        <PanelFoldButton panel="explorer" />
        <Tree />
        <Tree open={false} />
      </>,
    )
    rerender(
      <>
        <PanelFoldButton panel="explorer" />
        <Tree />
      </>,
    )
    expect(greyed('inspector.foldAll')).toBe(false)
  })
})
