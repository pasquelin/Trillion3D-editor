// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { fireEvent, render, screen } from '@/testing/library-fixtures'
import { describe, expect, it, vi } from 'vitest'
import { TreeColumnHead, type TreeColumn } from './TreeColumns'

const COLUMNS: TreeColumn[] = [
  { key: 'name', label: 'Nom', hint: 'Trie par nom', sortable: true },
  {
    key: 'size',
    label: 'Taille',
    hint: 'Trie par taille',
    rem: 5.5,
    numeric: true,
    sortable: true,
  },
]

// A title was clickable on its word only: a click beside « Taille », in its cell, did nothing.
describe('the head of a list with columns', () => {
  it('makes each title’s whole cell the button, its width and its tooltip on it', () => {
    const onSort = vi.fn()
    render(<TreeColumnHead columns={COLUMNS} sorted="name" descending={false} onSort={onSort} />)

    const size = screen.getByRole('button', { name: 'Taille' })
    expect(size.style.width).toContain('5.5rem')
    expect(size.getAttribute('data-tooltip-content')).toBe('Trie par taille')

    fireEvent.click(size)
    expect(onSort).toHaveBeenCalledWith('size')
  })
})
