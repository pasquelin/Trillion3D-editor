// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { act, render, screen } from '@/testing/library-fixtures'
import userEvent from '@/testing/userEvent-fixtures'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useProjectStore } from '@/stores/project'
import { useEditorStart } from './editorStart'
import { ShellPanelButton } from './ShellPanelButton'

afterEach(() => {
  useEditorStart.setState({ waiting: null })
  useProjectStore.setState({ known: false, project: null })
})

describe('a rail icon', () => {
  it('is greyed and opens nothing while the editor loads, and with no project', async () => {
    useEditorStart.setState({ waiting: { on: 'engine', step: null, completed: null, total: null } })
    const onClick = vi.fn()
    render(<ShellPanelButton icon={null} label="Journal" active={false} onClick={onClick} />)
    const button = screen.getByRole('button', { name: 'Journal' })
    expect(button).toHaveAttribute('aria-disabled', 'true')
    await userEvent.click(button)

    act(() => {
      useProjectStore.setState({ known: true, project: null })
      useEditorStart.setState({ waiting: null })
    })
    expect(button).toHaveAttribute('aria-disabled', 'true')
    await userEvent.click(button)
    expect(onClick).not.toHaveBeenCalled()

    // `as`: only whether a project is open is read here, not what it holds.
    act(() => useProjectStore.setState({ project: { name: 'Summer' } as never }))
    expect(button).not.toHaveAttribute('aria-disabled')
    await userEvent.click(button)
    expect(onClick).toHaveBeenCalledOnce()
  })
})
