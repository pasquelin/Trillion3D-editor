// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { describe, expect, it } from 'vitest'
import { render, screen } from '@/testing/library-fixtures'
import { MenuRow } from './MenuRow'
import { ROW_MEDIA_CONTROL } from './styles'

const row = (lit?: boolean) => (
  <MenuRow
    label="Addition"
    icon="M0 0"
    ink="text-domain-data"
    lit={lit}
    tip={{}}
    onSelect={() => {}}
  />
)

/** A searchable menu keeps the keys in its field: the arrows' row is lit by a prop, and alone. */
describe('MenuRow', () => {
  it('fills under the pointer in a plain menu', () => {
    render(row())
    expect(screen.getByRole('menuitem').className).toContain('hover:bg-accent')
  })

  it('wears the one fill of a searchable menu when lit, the glyph with it', () => {
    render(row(true))
    const item = screen.getByRole('menuitem')
    expect(item.classList.contains('bg-accent')).toBe(true)
    expect(item.className).not.toContain('hover:bg-accent')
    expect(item.querySelector('svg')?.getAttribute('class')).toContain('text-accent-content')
  })

  it('draws its picture in the box a row keeps for one, at the same height', () => {
    render(
      <MenuRow
        label="Brique"
        picture={<img alt="" data-testid="picture" />}
        tip={{}}
        onSelect={() => {}}
      />,
    )
    const item = screen.getByRole('menuitem')

    expect(item.className).toContain('h-(--sc-control)')
    const box = screen.getByTestId('picture').parentElement
    expect(box?.hasAttribute('data-menu-picture')).toBe(true)
    expect(box?.className).toContain(ROW_MEDIA_CONTROL)
  })

  it('reads as it always did without one', () => {
    render(row())

    expect(screen.getByRole('menuitem').querySelector('[data-menu-picture]')).toBeNull()
  })

  it('takes no fill under the pointer in a searchable menu while another row is lit', () => {
    render(row(false))
    const item = screen.getByRole('menuitem')
    expect(item.classList.contains('bg-accent')).toBe(false)
    expect(item.className).not.toContain('hover:bg-accent')
  })
})
