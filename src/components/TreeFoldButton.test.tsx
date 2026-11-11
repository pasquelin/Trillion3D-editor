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

/** A tree of one branch, open, which hears its panel's orders. */
function Tree() {
  const [open, setOpen] = useState(true)
  useFoldOrder('layers', open, setOpen)
  return <p>{open ? 'open' : 'folded'}</p>
}

/** The title row's button, and the tree under it while `drawn`. */
const Panel = ({ drawn }: { drawn: boolean }) => (
  <>
    <PanelFoldButton panel="layers" folds="folders" absent="No picture" />
    {drawn && <Tree />}
  </>
)

describe('a panel’s fold button', () => {
  // With no tree drawn it read « Unfold everything », lit, and its click was lost: orders are
  // never played to a tree that comes later.
  it('greys while no tree is drawn to hear it, saying why, and lights with one', () => {
    const { rerender } = render(<Panel drawn={false} />)
    const greyed = screen.getByRole('button', { name: t('inspector.unfoldAll') })
    expect(greyed.getAttribute('aria-disabled')).toBe('true')
    expect(greyed.getAttribute('data-tooltip-content')).toContain('No picture')
    fireEvent.click(greyed)
    expect(useTreeFolds.getState().layers.stamp).toBe(0)

    rerender(<Panel drawn />)
    const lit = screen.getByRole('button', { name: t('inspector.foldAll') })
    expect(lit.getAttribute('aria-disabled')).not.toBe('true')
    // What it folds, named: the panel's own rows.
    expect(lit.getAttribute('data-tooltip-content')).toContain(t('inspector.foldFoldersHint'))
    act(() => fireEvent.click(lit))
    expect(screen.queryByText('folded')).not.toBeNull()

    rerender(<Panel drawn={false} />)
    const gone = screen.getByRole('button', { name: t('inspector.unfoldAll') })
    expect(gone.getAttribute('aria-disabled')).toBe('true')
  })
})
