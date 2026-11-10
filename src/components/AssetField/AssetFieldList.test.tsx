// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { render, screen } from '@/testing/library-fixtures'
import userEvent from '@/testing/userEvent-fixtures'
import { describe, expect, it, vi } from 'vitest'
import { PICTURES } from '@shared/domain/asset'
import { AssetField } from './AssetField'

vi.mock('@/features/content/useThumbnail', () => ({ useThumbnail: () => undefined }))

/** A project of twenty thousand pictures, in two hundred folders. */
const MANY = Array.from(
  { length: 20_000 },
  (_, at) =>
    `Images/Set${String(at % 200).padStart(3, '0')}/Picture${String(at).padStart(5, '0')}.png`,
)

/**
 * The list draws only the rows on screen: a project of twenty thousand files must open as fast as
 * one of twenty, and a search through them stay instant.
 */
describe('the list of an asset field over a big project', () => {
  it('draws the rows in sight alone, whatever the project holds', async () => {
    render(
      <AssetField
        label="Texture"
        accepts={PICTURES}
        files={MANY}
        value={null}
        onChange={vi.fn()}
      />,
    )

    const started = performance.now()
    await userEvent.click(screen.getByRole('combobox', { name: 'Texture' }))
    const rows = await screen.findAllByRole('menuitemradio')
    const spent = performance.now() - started

    // The window of a virtual list, « None » included: tens of rows, never thousands.
    expect(rows.length).toBeGreaterThan(5)
    expect(rows.length).toBeLessThan(80)
    // Measured, not merely hoped: jsdom is many times slower than a browser, and still well within.
    expect(spent).toBeLessThan(2_000)
  })

  it('finds one file among them by what is typed', async () => {
    render(
      <AssetField
        label="Texture"
        accepts={PICTURES}
        files={MANY}
        value={null}
        onChange={vi.fn()}
      />,
    )
    await userEvent.click(screen.getByRole('combobox', { name: 'Texture' }))

    const started = performance.now()
    await userEvent.type(screen.getByRole('searchbox'), 'Picture19999')
    const spent = performance.now() - started

    expect(screen.getAllByRole('menuitemradio').map(row => row.textContent)).toEqual([
      'Picture19999.png',
    ])
    expect(spent).toBeLessThan(2_000)
  })

  it('reaches the last file with the keys, scrolled into sight', async () => {
    const onChange = vi.fn()
    render(
      <AssetField
        label="Texture"
        accepts={PICTURES}
        files={MANY}
        value={MANY.at(-2) ?? null}
        onChange={onChange}
      />,
    )
    await userEvent.click(screen.getByRole('combobox', { name: 'Texture' }))
    await screen.findByRole('searchbox')

    await userEvent.keyboard('{ArrowDown}{Enter}')

    expect(onChange).toHaveBeenCalledWith(MANY.at(-1))
  })
})
