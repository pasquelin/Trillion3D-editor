// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import type { IDockviewPanelProps } from 'dockview-react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { documentId, useFrontDocument, type DocumentParams } from '@/features/shell/documents'
import { IS_MAC } from '@/helpers/platform'
import { i18n } from '@/i18n/i18n'
import { act, fireEvent, render, screen, within } from '@/testing/library-fixtures'
import { GuiDocument } from './GuiDocument'

/** The interface editor's zoom: the bar a picture has, its keys too, each through `gui.view`. */

const ran = vi.fn()
vi.mock('@/core/actions/registry', async importOriginal => ({
  ...(await importOriginal<typeof import('@/core/actions/registry')>()),
  act: (name: string, input: unknown, source: string) => ran(name, input, source),
}))
// The page draws through the engine's measures, which jsdom has none of; the bar is beside it.
vi.mock('./GuiStage', () => ({ GuiStage: () => null }))
vi.mock('./guiFiles', async importOriginal => ({
  ...(await importOriginal<typeof import('./guiFiles')>()),
  ensureGui: () => Promise.resolve(),
}))

const PATH = 'GUI/HUD.ui.json'

// `as`: the document reads its params alone of what the dock hands a panel.
const panel = { params: { path: PATH } } as IDockviewPanelProps<DocumentParams>

async function opened() {
  render(<GuiDocument {...panel} />)
  await act(() => new Promise<void>(resolve => setTimeout(resolve, 0)))
  return screen.getByRole('toolbar', { name: i18n.t('imageView.zoomBar') })
}

beforeEach(() => {
  ran.mockClear()
  useFrontDocument.setState({ id: documentId('gui', PATH) })
})

afterEach(() => useFrontDocument.setState({ id: null }))

describe('the interface editor’s zoom', () => {
  it('is the shared zoom bar, each of its steps the action an agent calls', async () => {
    const bar = await opened()

    for (const button of within(bar).getAllByRole('button')) fireEvent.click(button)

    expect(ran.mock.calls).toEqual(
      ['out', 'actual', 'in', 'fit'].map(zoom => ['gui.view', { path: PATH, zoom }, 'ui']),
    )
  })

  // The bar's tooltips name the keys: pressed in the interface's tab, they take the same steps.
  it('answers the keys the bar shows', async () => {
    await opened()
    const chord = IS_MAC ? { metaKey: true } : { ctrlKey: true }

    for (const code of ['Equal', 'Minus', 'Digit0', 'Digit1'])
      document.body.dispatchEvent(
        new KeyboardEvent('keydown', { code, bubbles: true, cancelable: true, ...chord }),
      )

    expect(ran.mock.calls).toEqual(
      ['in', 'out', 'fit', 'actual'].map(zoom => ['gui.view', { path: PATH, zoom }, 'shortcut']),
    )
  })
})
