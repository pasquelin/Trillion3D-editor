// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { render, screen } from '@/testing/library-fixtures'
import userEvent from '@/testing/userEvent-fixtures'
import { describe, expect, it, vi } from 'vitest'
import { PICTURES } from '@shared/domain/asset'
import { AssetField, type AssetFieldProps } from './AssetField'

/** What the menu's rows run, as an agent would: `files.open`, `files.reveal`. */
const acted = vi.hoisted(() => vi.fn())
vi.mock('@/core/actions/registry', async importOriginal => ({
  ...(await importOriginal<typeof import('@/core/actions/registry')>()),
  act: acted,
}))

const rightClick = async (props: Partial<AssetFieldProps> = {}): Promise<void> => {
  const { container } = render(
    <AssetField
      label="Texture"
      value="Images/Brick.png"
      accepts={PICTURES}
      files={['Images/Brick.png']}
      onChange={vi.fn()}
      {...props}
    />,
  )
  await userEvent.pointer({ keys: '[MouseRight]', target: container.firstElementChild as Element })
}

describe('the third gesture of an asset field', () => {
  /** Everything the FIELD can do, on every field: before, the eight channels of a material alone. */
  it('holds what the field can do, and runs it', async () => {
    await rightClick()

    await userEvent.click(screen.getByRole('menuitem', { name: 'Ouvrir' }))

    expect(acted).toHaveBeenCalledWith('files.open', { path: 'Images/Brick.png' }, 'ui')
  })

  it('empties the field from its menu', async () => {
    const onChange = vi.fn()
    await rightClick({ onChange })

    await userEvent.click(screen.getByRole('menuitem', { name: 'Vider' }))

    expect(onChange).toHaveBeenCalledWith(null)
  })

  // A field that cannot be emptied has no such state to reach.
  it('offers no emptying where the field cannot be empty', async () => {
    await rightClick({ clearable: false })

    expect(screen.queryByRole('menuitem', { name: 'Vider' })).toBeNull()
  })

  /** A document outlives the file it points at: a path the project lost opens nothing. */
  it('offers no opening for a file the project no longer holds', async () => {
    await rightClick({ value: 'Images/Gone.png' })

    expect(screen.queryByRole('menuitem', { name: 'Ouvrir' })).toBeNull()
    expect(screen.getByRole('menuitem', { name: 'Parcourir…' })).toBeInTheDocument()
  })

  // A right-click that opens an empty surface answers by covering the row it was aimed at.
  it('opens nothing at all on a field with nothing to offer', async () => {
    await rightClick({ value: null, onChange: undefined })

    expect(screen.queryByRole('menu')).toBeNull()
  })
})
