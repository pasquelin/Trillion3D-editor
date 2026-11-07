// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { mdiCursorDefaultOutline, mdiPencil } from '@mdi/js'
import { render, screen } from '@/testing/library-fixtures'
import userEvent from '@/testing/userEvent-fixtures'
import { describe, expect, it, vi } from 'vitest'
import { Toolbar } from './Toolbar'
import type { ToolbarItem } from './tools'

/** Ported from AI Desktop Studio's `Toolbar.test.tsx`, on the editor's own i18n keys. */

// The expected labels below are French because they come from the i18n bundle: they are
// user-facing text, not identifiers.
const TOOLS: ToolbarItem[] = [
  { id: 'select', labelKey: 'common.close', icon: mdiCursorDefaultOutline, shortcut: 'V' },
  { id: 'brush', labelKey: 'common.save', icon: mdiPencil, shortcut: 'B' },
]

const [FIRST, SECOND] = TOOLS
if (!FIRST || !SECOND) throw new Error('two tools')

describe('Toolbar', () => {
  it('renders one button per tool and flags the active one', () => {
    render(<Toolbar tools={TOOLS} activeTool="brush" onTool={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'Enregistrer (B)' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    expect(screen.getByRole('button', { name: 'Fermer (V)' })).toHaveAttribute(
      'aria-pressed',
      'false',
    )
  })

  it('leaves out a tool nothing can receive', () => {
    render(<Toolbar tools={[FIRST, { ...SECOND, unavailable: true }]} onTool={vi.fn()} />)

    expect(screen.getByRole('button', { name: 'Fermer (V)' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Enregistrer (B)' })).not.toBeInTheDocument()
  })

  // Declared, not wired yet: greyed, never hidden — the bar never conceals what is coming.
  // `aria-disabled` rather than `disabled`, which would take the hover and its tooltip with it.
  it('greys a tool that is merely disabled', () => {
    render(<Toolbar tools={[FIRST, { ...SECOND, disabled: true }]} onTool={vi.fn()} />)

    expect(screen.getByRole('button', { name: 'Enregistrer (B)' })).toHaveAttribute(
      'aria-disabled',
      'true',
    )
  })

  // A group that vanished entirely would otherwise fuse the two around it into one run of icons.
  it('hands the separator of a dropped tool to the next one shown', () => {
    const tools: ToolbarItem[] = [
      FIRST,
      { ...SECOND, id: 'gone', separatorBefore: true, unavailable: true },
      { ...SECOND, id: 'after' },
    ]
    const { container } = render(<Toolbar tools={tools} onTool={vi.fn()} />)

    expect(container.querySelectorAll('span[aria-hidden="true"].bg-border')).toHaveLength(1)
  })

  // A toggle and an armed tool are two questions, drawn the same way: snapping being on says
  // nothing about which tool is armed.
  it('draws a pressed toggle without anything being armed', () => {
    render(<Toolbar tools={[{ ...FIRST, pressed: true }, SECOND]} onTool={vi.fn()} />)

    expect(screen.getByRole('button', { name: 'Fermer (V)' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
  })

  it('leaves the armed tool pressed even when another one reports itself off', () => {
    render(
      <Toolbar
        tools={[FIRST, { ...SECOND, pressed: false }]}
        activeTool="brush"
        onTool={vi.fn()}
      />,
    )

    expect(screen.getByRole('button', { name: 'Enregistrer (B)' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
  })

  it('reports the chosen tool', async () => {
    const onTool = vi.fn()
    render(<Toolbar tools={TOOLS} onTool={onTool} />)
    await userEvent.click(screen.getByRole('button', { name: 'Fermer (V)' }))
    expect(onTool).toHaveBeenCalledWith('select')
  })

  // The Edit menu is the one place history lives; a bar that drew its own pair said the editor
  // had two of them.
  it('draws no history of its own', () => {
    render(<Toolbar tools={TOOLS} onTool={vi.fn()} />)
    expect(screen.queryByRole('button', { name: /Annuler/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Rétablir/ })).not.toBeInTheDocument()
  })

  it('declares its orientation', () => {
    render(<Toolbar tools={TOOLS} onTool={vi.fn()} orientation="horizontal" />)
    expect(screen.getByRole('toolbar')).toHaveAttribute('aria-orientation', 'horizontal')
  })

  it('tips to the side when vertical, so a tooltip never covers the button above', () => {
    render(<Toolbar tools={TOOLS} onTool={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'Enregistrer (B)' })).toHaveAttribute(
      'data-tooltip-place',
      'right',
    )
  })

  it('tips above when horizontal', () => {
    render(<Toolbar tools={TOOLS} onTool={vi.fn()} orientation="horizontal" />)
    expect(screen.getByRole('button', { name: 'Enregistrer (B)' })).toHaveAttribute(
      'data-tooltip-place',
      'top',
    )
  })

  it('tips a tool’s description while keeping its name terse', () => {
    const described: ToolbarItem[] = [
      { id: 'brush', labelKey: 'common.save', descriptionKey: 'common.close', icon: mdiPencil },
    ]
    render(<Toolbar tools={described} onTool={vi.fn()} />)

    const button = screen.getByRole('button', { name: 'Enregistrer' })
    expect(button).toHaveAttribute('data-tooltip-content', 'Fermer')
  })

  /** A tooltip that has to name what the click will act ON. */
  it('fills the holes of a description with what the caller gave it', () => {
    const named: ToolbarItem[] = [
      {
        id: 'count',
        labelKey: 'common.save',
        descriptionKey: 'status.actors',
        descriptionValues: { count: '3', selected: '1' },
        icon: mdiPencil,
      },
    ]
    render(<Toolbar tools={named} onTool={vi.fn()} />)

    expect(screen.getByRole('button', { name: 'Enregistrer' })).toHaveAttribute(
      'data-tooltip-content',
      '3 acteurs · 1 sélectionnés',
    )
  })
})

const WITH_MODES: ToolbarItem[] = [
  {
    id: 'eraser',
    labelKey: 'common.close',
    icon: mdiPencil,
    modes: [
      {
        id: 'point',
        labelKey: 'common.close',
        descriptionKey: 'sceneTools.selectHint',
        icon: mdiPencil,
      },
      {
        id: 'selection',
        labelKey: 'common.save',
        descriptionKey: 'sceneTools.selectHint',
        icon: mdiPencil,
      },
    ],
  },
]

const SINGLE_MODE: ToolbarItem[] = [
  {
    id: 'eraser',
    labelKey: 'common.close',
    icon: mdiPencil,
    modes: [
      {
        id: 'point',
        labelKey: 'common.close',
        descriptionKey: 'sceneTools.selectHint',
        icon: mdiPencil,
      },
    ],
  },
]

describe('Toolbar modes', () => {
  it('opens the modes of a tool on hover', async () => {
    render(<Toolbar tools={WITH_MODES} onTool={vi.fn()} onMode={vi.fn()} />)
    await userEvent.hover(screen.getByRole('button', { name: 'Fermer' }))
    expect(await screen.findByRole('menu')).toBeInTheDocument()
  })

  it('reports the chosen mode', async () => {
    const onMode = vi.fn()
    render(<Toolbar tools={WITH_MODES} onTool={vi.fn()} onMode={onMode} />)

    await userEvent.hover(screen.getByRole('button', { name: 'Fermer' }))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Enregistrer' }))
    expect(onMode).toHaveBeenCalledWith('eraser', 'selection')
  })

  // The bar's own buttons are icons and need a name; its rows show one, so they take the
  // sentence alone — an `aria-label` there would replace the visible label (WCAG 2.5.3).
  it('explains a mode row without giving it a name of its own', async () => {
    render(<Toolbar tools={WITH_MODES} onTool={vi.fn()} onMode={vi.fn()} />)

    await userEvent.hover(screen.getByRole('button', { name: 'Fermer' }))

    const row = await screen.findByRole('menuitem', { name: 'Enregistrer' })
    expect(row).toHaveAttribute('data-tooltip-place', 'right')
    expect(row.getAttribute('data-tooltip-content')).not.toBe('Enregistrer')
    expect(row).not.toHaveAttribute('aria-label')
  })

  it('opens no menu for a tool with a single mode', async () => {
    // One mode is nothing to choose: the button acts directly.
    render(<Toolbar tools={SINGLE_MODE} onTool={vi.fn()} onMode={vi.fn()} />)
    await userEvent.hover(screen.getByRole('button', { name: 'Fermer' }))
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
  })

  /**
   * Rows and no armed mode is a menu of ACTIONS — Add a cube. Its click opens what hovering would
   * have and arms nothing.
   */
  it('arms nothing on click when the group carries no armed mode', async () => {
    const onTool = vi.fn()
    render(<Toolbar tools={WITH_MODES} onTool={onTool} onMode={vi.fn()} />)

    await userEvent.click(screen.getByRole('button', { name: 'Fermer' }))

    expect(onTool).not.toHaveBeenCalled()
    expect(await screen.findByRole('menuitem', { name: 'Enregistrer' })).toBeInTheDocument()
  })

  /** A group that DOES arm still acts on click: the menu only offers to switch mode. */
  it('acts on click when the group is armed on one of its modes', async () => {
    const onTool = vi.fn()
    const armed = WITH_MODES.map(tool => ({ ...tool, activeMode: 'point' }))
    render(<Toolbar tools={armed} onTool={onTool} onMode={vi.fn()} />)

    await userEvent.click(screen.getByRole('button', { name: 'Fermer' }))

    expect(onTool).toHaveBeenCalledWith('eraser')
  })

  /** A button that acts announces no pressed state. */
  it('gives a menu of actions no pressed state', () => {
    render(<Toolbar tools={WITH_MODES} onTool={vi.fn()} onMode={vi.fn()} />)

    expect(screen.getByRole('button', { name: 'Fermer' })).not.toHaveAttribute('aria-pressed')
  })

  it('closes the menu once a mode is chosen', async () => {
    render(<Toolbar tools={WITH_MODES} onTool={vi.fn()} onMode={vi.fn()} />)

    await userEvent.hover(screen.getByRole('button', { name: 'Fermer' }))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Enregistrer' }))
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
  })
})
