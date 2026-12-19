// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { act, render, screen } from '@/testing/library-fixtures'
import userEvent from '@/testing/userEvent-fixtures'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { i18n, i18nReady } from '@/i18n/i18n'
import { useProjectStore } from '@/stores/project'
import { useEditorStart, type StartWait } from './editorStart'
import { panelSpec, type PanelId } from './panels'
import { ShellPanelButton } from './ShellPanelButton'

const LOADING: StartWait = { on: 'engine', step: null, completed: null, total: null }

/** The rail icon of `panel`, named as the chassis names it: by the panel's title. */
function railIcon(panel: PanelId, onClick: () => void): HTMLElement {
  const label = i18n.t(panelSpec(panel).title)
  render(<ShellPanelButton icon={null} label={label} active={false} onClick={onClick} />)
  return screen.getByRole('button', { name: label })
}

const loadedWithNone = () =>
  act(() => {
    useProjectStore.setState({ known: true, project: null })
    useEditorStart.setState({ waiting: null })
  })

beforeAll(async () => {
  await i18nReady
})

afterEach(() => {
  useEditorStart.setState({ waiting: null })
  useProjectStore.setState({ known: false, project: null })
})

describe('a rail icon', () => {
  it('is greyed and opens nothing while the editor loads, and with no project', async () => {
    useEditorStart.setState({ waiting: LOADING })
    const onClick = vi.fn()
    const button = railIcon('content', onClick)
    expect(button).toHaveAttribute('aria-disabled', 'true')
    await userEvent.click(button)

    loadedWithNone()
    expect(button).toHaveAttribute('aria-disabled', 'true')
    await userEvent.click(button)
    expect(onClick).not.toHaveBeenCalled()

    // `as`: only whether a project is open is read here, not what it holds.
    act(() => useProjectStore.setState({ project: { name: 'Summer' } as never }))
    expect(button).not.toHaveAttribute('aria-disabled')
    await userEvent.click(button)
    expect(onClick).toHaveBeenCalledOnce()
  })

  // Why the last project did not reopen is said in the Output Log.
  it.each<PanelId>(['log', 'problems'])(
    'of what the editor says (%s) is greyed while it loads only',
    async panel => {
      useEditorStart.setState({ waiting: LOADING })
      const onClick = vi.fn()
      const button = railIcon(panel, onClick)
      expect(button).toHaveAttribute('aria-disabled', 'true')

      loadedWithNone()
      expect(button).not.toHaveAttribute('aria-disabled')
      await userEvent.click(button)
      expect(onClick).toHaveBeenCalledOnce()
    },
  )
})
