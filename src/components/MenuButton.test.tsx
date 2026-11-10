// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { mdiOpenInNew } from '@mdi/js'
import { describe, expect, it } from 'vitest'
import { HINT_RIGHT, TIP_RIGHT } from '@/helpers/tooltip'
import { render, screen } from '@/testing/library-fixtures'
import userEvent from '@/testing/userEvent-fixtures'
import { MenuButton } from './MenuButton'
import { MenuRow } from './MenuRow'

/** A button of two rows, so it opens a menu rather than acting. */
const twoRows = (opensOnHover?: boolean) => (
  <MenuButton
    icon={mdiOpenInNew}
    label="Files"
    description="Lists the files"
    tooltip={TIP_RIGHT}
    rowCount={2}
    opensOnClick
    opensOnHover={opensOnHover}
    rows={() => (
      <>
        <MenuRow label="One" tip={HINT_RIGHT('The first file')} onSelect={() => {}} />
        <MenuRow label="Two" tip={HINT_RIGHT('The second file')} onSelect={() => {}} />
      </>
    )}
  />
)

const shown = () => screen.queryByText('Two') !== null

describe('a menu button', () => {
  it('opens its menu as the pointer comes over it', async () => {
    render(twoRows())

    await userEvent.setup().hover(screen.getByRole('button', { name: 'Files' }))

    expect(shown()).toBe(true)
  })

  // One per Outliner row: going down the column raised a menu over each next row.
  it('opens it on a click alone when the hover may not, and keeps it up under the pointer', async () => {
    render(twoRows(false))
    const user = userEvent.setup()
    const button = screen.getByRole('button', { name: 'Files' })

    await user.hover(button)
    expect(shown()).toBe(false)

    await user.click(button)
    expect(shown()).toBe(true)
  })
})
