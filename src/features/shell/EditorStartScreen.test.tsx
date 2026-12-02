// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { act, render, renderHook, screen, waitFor } from '@/testing/library-fixtures'
import userEvent from '@/testing/userEvent-fixtures'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { registerAllActions } from '@/core/actions/catalog'
import { onAction } from '@/core/actions/registry'
import { IS_MAC } from '@/helpers/platform'
import { i18n, i18nReady } from '@/i18n/i18n'
import { useEditorStart, type StartWait } from './editorStart'
import { EditorStartScreen, UnderStartScreen, WithStartScreen } from './EditorStartScreen'
import { keysQuiet } from './shortcuts'
import { useGlobalShortcuts } from './useGlobalShortcuts'

/** The platform's command modifier: ⌘ on a Mac, Ctrl elsewhere. */
const CHORD: KeyboardEventInit = IS_MAC ? { metaKey: true } : { ctrlKey: true }

/** A text read as it is written: the French keeps its no-break space before a colon. */
const asWritten = { normalizer: (text: string) => text }

const wait = (on: StartWait['on'], step: StartWait['step'] = null, counts?: [number, number]) =>
  useEditorStart.setState({
    waiting: { on, step, completed: counts?.[0] ?? null, total: counts?.[1] ?? null },
  })

beforeAll(async () => {
  registerAllActions()
  await i18nReady
})

afterEach(() => {
  wait('engine')
  useEditorStart.setState({ wayOut: false })
})

describe('the editor’s start screen', () => {
  it('says what it waits for, in order: the project, the engine, the scene', () => {
    wait('project')
    render(<EditorStartScreen />)
    expect(screen.getByText(i18n.t('editorStart.project'))).toBeInTheDocument()
    act(() => wait('engine'))
    expect(screen.getByText(i18n.t('editorStart.engine'))).toBeInTheDocument()
    act(() => wait('scene'))
    expect(screen.getByText(i18n.t('editorStart.scene'))).toBeInTheDocument()
  })

  it('follows the engine’s step in the editor’s words, its count as a bar', () => {
    wait('scene', 'lightingPrograms', [3, 4])
    render(<EditorStartScreen />)
    const step = i18n.t('editorStart.steps.lightingPrograms')
    expect(
      screen.getByText(i18n.t('editorStart.sceneStep', { step }), asWritten),
    ).toBeInTheDocument()
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '75')
    act(() => wait('scene', 'image'))
    const drawing = i18n.t('editorStart.steps.image')
    expect(
      screen.getByText(i18n.t('editorStart.sceneStep', { step: drawing }), asWritten),
    ).toBeInTheDocument()
    // A step that counts nothing draws no bar.
    expect(screen.queryByRole('progressbar')).toBeNull()
  })

  it('leaves once the editor has started, and stays gone', () => {
    wait('project')
    const { container } = render(<EditorStartScreen />)
    act(() => useEditorStart.setState({ waiting: null }))
    expect(container.childElementCount).toBe(0)
  })

  it('says its sentence alone to a reader of the page, as it changes', () => {
    wait('scene', 'fields', [1, 4])
    render(<EditorStartScreen />)
    const status = screen.getByRole('status')
    const words = i18n.t('editorStart.sceneStep', { step: i18n.t('editorStart.steps.fields') })
    // Never held back: a busy region says nothing until it is no longer busy.
    expect(status).not.toHaveAttribute('aria-busy')
    expect(status).toHaveAttribute('aria-live', 'polite')
    // The sentence alone: the bar's every tick is not read out, nor the way out.
    expect(status.textContent).toBe(words)
    expect(status.contains(screen.getByRole('progressbar'))).toBe(false)
    act(() => useEditorStart.setState({ wayOut: true }))
    expect(status.contains(screen.getByRole('button'))).toBe(false)
  })
})

describe('the way out of the start screen', () => {
  const showLabel = () => i18n.t('editorStart.showEditor')

  it('is not offered before the screen has stood a while', () => {
    wait('scene', 'models', [1, 9])
    render(<EditorStartScreen />)
    expect(screen.queryByRole('button', { name: showLabel() })).toBeNull()
  })

  it('explains itself in a tooltip drawn over the screen, out of the editor held inert', async () => {
    wait('scene', 'models', [1, 9])
    render(
      <WithStartScreen>
        <button type="button">Save</button>
      </WithStartScreen>,
    )
    act(() => useEditorStart.setState({ wayOut: true }))
    await userEvent.hover(screen.getByRole('button', { name: showLabel() }))
    const tip = await waitFor(() => screen.getByRole('tooltip'), { timeout: 3000 })
    // As written: the French keeps its no-break space before a colon.
    expect(tip.textContent).toBe(i18n.t('editorStart.showEditorHint'))
    expect(tip.closest('[inert]')).toBeNull()
    // After the screen in the page's order, on its layer: drawn over it.
    expect(screen.getByRole('status').compareDocumentPosition(tip)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    )
  })

  it('once offered, shows the editor for good, from the keyboard', async () => {
    wait('scene', 'models', [1, 9])
    const { container } = render(<EditorStartScreen />)
    act(() => useEditorStart.setState({ wayOut: true }))
    const button = screen.getByRole('button', { name: showLabel() })
    button.focus()
    await userEvent.keyboard('{Enter}')
    expect(useEditorStart.getState().waiting).toBeNull()
    expect(container.childElementCount).toBe(0)
  })
})

describe('the editor under the start screen', () => {
  it('is out of reach while the screen stands, with no box of its own', () => {
    wait('project')
    render(
      <UnderStartScreen>
        <button type="button">Save</button>
      </UnderStartScreen>,
    )
    const under = screen.getByRole('button', { name: 'Save', hidden: true }).parentElement
    expect(under).toHaveAttribute('inert')
    expect(under).toHaveClass('contents')
    act(() => useEditorStart.setState({ waiting: null }))
    expect(under).not.toHaveAttribute('inert')
  })

  it('hears no shortcut while the screen stands', () => {
    wait('project')
    expect(keysQuiet(new KeyboardEvent('keydown', { key: 's', metaKey: true }))).toBe(true)
    useEditorStart.setState({ waiting: null })
    expect(keysQuiet(new KeyboardEvent('keydown', { key: 's', metaKey: true }))).toBe(false)
  })

  it('keeps a chord the editor binds from the browser while the screen stands, and runs it not', () => {
    wait('project')
    const ran: string[] = []
    const stop = onAction(event => void ran.push(event.name))
    const { unmount } = renderHook(() => useGlobalShortcuts())
    const press = (init: KeyboardEventInit) => {
      const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })
      window.dispatchEvent(event)
      return event.defaultPrevented
    }
    // Save: the editor's, no "Save Page As" over its start screen.
    expect(press({ key: 's', code: 'KeyS', ...CHORD })).toBe(true)
    // The developer tools: none of the editor's.
    expect(press({ key: 'i', code: 'KeyI', altKey: true, ...CHORD })).toBe(false)
    expect(ran).toEqual([])
    unmount()
    stop()
  })
})
