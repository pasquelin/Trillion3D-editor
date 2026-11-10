// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { fireEvent, render, screen, waitFor } from '@/testing/library-fixtures'
import { describe, expect, it, vi } from 'vitest'
import { DraftNameField } from './DraftNameField'

const field = (onCommit: (name: string) => boolean | Promise<boolean>) =>
  render(<DraftNameField label="Name" hint={{}} value="One" scId="x" onCommit={onCommit} />)

describe('DraftNameField', () => {
  it('commits the draft on Enter and on blur, not when unchanged', async () => {
    const onCommit = vi.fn(() => true)
    field(onCommit)
    const input = screen.getByRole('textbox')
    fireEvent.blur(input)
    expect(onCommit).not.toHaveBeenCalled()
    fireEvent.change(input, { target: { value: 'Two' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    await waitFor(() => expect(onCommit).toHaveBeenCalledWith('Two'))
  })

  it('gives the standing name back when refused', async () => {
    field(async () => false)
    const input = screen.getByRole('textbox')
    fireEvent.change(input, { target: { value: 'Two' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    await waitFor(() => expect((input as HTMLInputElement).value).toBe('One'))
  })
})
