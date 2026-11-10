// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { fireEvent, render, screen } from '@/testing/library-fixtures'
import { describe, expect, it, vi } from 'vitest'
import { TypeAddMenu } from './TypeAddMenu'

describe('TypeAddMenu', () => {
  it('lists one row per type and adds the one picked, closing the menu', () => {
    const onAdd = vi.fn()
    render(
      <TypeAddMenu
        icon="M0 0"
        label="Add"
        description="Adds one"
        types={['a', 'b']}
        rowLabel={type => `Type ${type}`}
        rowHint={type => `About ${type}`}
        onAdd={onAdd}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: /Add/ }))
    fireEvent.click(screen.getByText('Type b'))
    expect(onAdd).toHaveBeenCalledWith('b')
    expect(screen.queryByText('Type a')).toBeNull()
  })
})
