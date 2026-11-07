// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { mdiPlus } from '@mdi/js'
import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@/testing/library-fixtures'
import userEvent from '@/testing/userEvent-fixtures'
import { SequenceHeadersPicker } from './SequenceHeadersPicker'

const item = (key: string) => ({ key, label: key, hint: `${key} hint` })

/** A menu opens from two rows: with one file offered, the press has to take that file. */
describe('SequenceHeadersPicker', () => {
  it('takes the one file offered on a press', async () => {
    const onPick = vi.fn()
    render(
      <SequenceHeadersPicker
        icon={mdiPlus}
        label="Add"
        description="Adds a file"
        items={[item('only')]}
        onPick={onPick}
      />,
    )
    await userEvent.click(screen.getByRole('button', { name: 'Add' }))
    expect(onPick).toHaveBeenCalledExactlyOnceWith('only')
  })

  it('still opens a menu over several files, and takes none on the press', async () => {
    const onPick = vi.fn()
    render(
      <SequenceHeadersPicker
        icon={mdiPlus}
        label="Add"
        description="Adds a file"
        items={[item('one'), item('two')]}
        onPick={onPick}
      />,
    )
    await userEvent.click(screen.getByRole('button', { name: 'Add' }))
    expect(onPick).not.toHaveBeenCalled()
    expect(screen.getByRole('menuitem', { name: 'two' })).toBeTruthy()
  })
})
