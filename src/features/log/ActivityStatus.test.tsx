// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { beforeEach, describe, expect, it } from 'vitest'
import { STATUS_BUTTON } from '@/components/styles'
import { render, screen } from '@/testing/library-fixtures'
import userEvent from '@/testing/userEvent-fixtures'
import { clearLog, useLogStore, writeLog } from '@/stores/editor'
import { ActivityStatus } from './ActivityStatus'

/** Ported from AI Desktop Studio's `ActivityStatus.test.tsx`, on the editor's log store. */

beforeEach(() => {
  clearLog()
})

describe('the journal indicator', () => {
  // Icon-only it was a 12 x 12 target; `STATUS_BUTTON` carries why, and the gauges that fix it.
  it('offers the target the status line shares', () => {
    render(<ActivityStatus />)

    expect(screen.getByRole('button', { name: 'Afficher le journal' })).toHaveClass(STATUS_BUTTON)
  })

  /**
   * Re-clicking the indicator was the only way out, and nobody has that reflex: it reads as a
   * state, not as a close button.
   */
  it('closes on a press beside it', async () => {
    render(
      <>
        <ActivityStatus />
        <button type="button">Ailleurs</button>
      </>,
    )
    await userEvent.click(screen.getByRole('button', { name: 'Afficher le journal' }))
    const panel = screen.getByRole('button', { name: 'Afficher le journal' })
    expect(panel).toHaveAttribute('aria-expanded', 'true')

    await userEvent.click(screen.getByRole('button', { name: 'Ailleurs' }))

    expect(panel).toHaveAttribute('aria-expanded', 'false')
  })

  it('closes on Escape', async () => {
    render(<ActivityStatus />)
    const button = screen.getByRole('button', { name: 'Afficher le journal' })
    await userEvent.click(button)

    await userEvent.keyboard('{Escape}')

    expect(button).toHaveAttribute('aria-expanded', 'false')
  })

  it('counts the failures the journal holds', () => {
    writeLog('error', 'engine', 'WebGPU is not available')
    writeLog('warning', 'engine', 'Shadows are off')

    render(<ActivityStatus />)

    expect(screen.getByText('1 échec')).toHaveClass('text-danger')
  })

  // Opening it IS reading it: the toasts have said their piece by the time one gets here.
  it('marks every failure read as it opens', async () => {
    writeLog('error', 'engine', 'WebGPU is not available')
    render(<ActivityStatus />)

    await userEvent.click(screen.getByRole('button', { name: 'Afficher le journal' }))

    expect(useLogStore.getState().unread).toEqual([])
  })
})
