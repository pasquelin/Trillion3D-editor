// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { fireEvent, render, screen } from '@/testing/library-fixtures'
import { describe, expect, it, vi } from 'vitest'
import { Button, type ButtonProps } from './Button'
import { FolderPickerCreate } from './FolderPicker/FolderPickerCreate'
import { SettingActionLine } from './Setting/SettingActionLine'
import { WindowButton } from './WindowButton'
import { WindowIconButton } from './WindowIconButton'
import { WindowNavItem } from './WindowNav/WindowNavItem'

const WHY = { 'data-tooltip-content': 'Ouvrez d’abord une scène.' }

/** Greyed through `aria-disabled`: `disabled` dispatches no pointer event, so no tooltip opens. */
const refuses = (button: HTMLElement) => {
  expect(button).toHaveAttribute('aria-disabled', 'true')
  expect(button).not.toHaveAttribute('disabled')
}

describe('a button that waits on something inactive', () => {
  it('Button: stays hoverable, says why, takes no click', () => {
    const onClick = vi.fn()
    render(
      <Button disabled onClick={onClick} {...WHY}>
        Mesurer
      </Button>,
    )
    const button = screen.getByRole('button', { name: 'Mesurer' })
    refuses(button)
    expect(button).toHaveAttribute('data-tooltip-content', WHY['data-tooltip-content'])
    fireEvent.click(button)
    expect(onClick).not.toHaveBeenCalled()
  })

  it.each<[ButtonProps['variant'], string]>([
    ['primary', 'aria-disabled:hover:bg-accent'],
    ['neutral', 'aria-disabled:hover:bg-surface'],
  ])('Button: %s takes no hover while refused, keeping its resting fill', (variant, kept) => {
    render(
      <Button disabled variant={variant}>
        Mesurer
      </Button>,
    )
    expect(screen.getByRole('button', { name: 'Mesurer' }).className).toContain(kept)
  })

  it('Button: an enabled one still runs and wears no refusal', () => {
    const onClick = vi.fn()
    render(<Button onClick={onClick}>Mesurer</Button>)
    const button = screen.getByRole('button', { name: 'Mesurer' })
    expect(button).not.toHaveAttribute('aria-disabled')
    fireEvent.click(button)
    expect(onClick).toHaveBeenCalledOnce()
  })

  it('Button: a refused submit sends nothing, where `disabled` used to stop the form', () => {
    const onSubmit = vi.fn((event: { preventDefault: () => void }) => event.preventDefault())
    render(
      <form onSubmit={onSubmit}>
        <Button type="submit" disabled>
          Envoyer
        </Button>
      </form>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Envoyer' }))
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('WindowButton: the same, and it gives the pointer back to its tooltip', () => {
    const onClick = vi.fn()
    render(
      <WindowButton disabled onClick={onClick} {...WHY}>
        Compiler
      </WindowButton>,
    )
    const button = screen.getByRole('button', { name: 'Compiler' })
    refuses(button)
    // daisyUI's `.btn[aria-disabled=true]` sets `pointer-events: none`, which would kill the tip:
    // given back in `editor.css` for every `.btn`, so the class is what this button must wear.
    expect(button.classList.contains('btn')).toBe(true)
    fireEvent.click(button)
    expect(onClick).not.toHaveBeenCalled()
  })

  it('WindowButton: a refused submit sends nothing', () => {
    const onSubmit = vi.fn((event: { preventDefault: () => void }) => event.preventDefault())
    render(
      <form onSubmit={onSubmit}>
        <WindowButton type="submit" disabled>
          Créer
        </WindowButton>
      </form>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Créer' }))
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('WindowIconButton: a glyph refused keeps its name and its tooltip', () => {
    const onClick = vi.fn()
    render(<WindowIconButton path="M0 0" label="Objets" tooltip={WHY} disabled onClick={onClick} />)
    const button = screen.getByRole('button', { name: 'Objets' })
    refuses(button)
    expect(button).toHaveAttribute('data-tooltip-content', WHY['data-tooltip-content'])
    fireEvent.click(button)
    expect(onClick).not.toHaveBeenCalled()
  })

  it('WindowIconButton: a refused click still stays inside its row', () => {
    const onRow = vi.fn()
    render(
      <div onClick={onRow}>
        <WindowIconButton path="M0 0" label="Objets" tooltip={WHY} disabled onClick={vi.fn()} />
      </div>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Objets' }))
    expect(onRow).not.toHaveBeenCalled()
  })

  it('WindowNavItem: an entry refused does not select, and says why', () => {
    const onSelect = vi.fn()
    render(
      <ul>
        <WindowNavItem active={false} hint="Ouvrez d’abord un projet." onSelect={onSelect} disabled>
          Scène
        </WindowNavItem>
      </ul>,
    )
    const button = screen.getByRole('button', { name: 'Scène' })
    refuses(button)
    expect(button).toHaveAttribute('data-tooltip-content', 'Ouvrez d’abord un projet.')
    fireEvent.click(button)
    expect(onSelect).not.toHaveBeenCalled()
  })

  it('SettingActionLine: refused, it neither asks nor runs', () => {
    const onRun = vi.fn()
    const confirm = vi.spyOn(window, 'confirm')
    render(
      <SettingActionLine
        title="Fusion"
        help="Rien à fusionner."
        button="Fusionner"
        confirm="Sûr ?"
        disabled
        onRun={onRun}
      />,
    )
    const button = screen.getByRole('button', { name: 'Fusionner' })
    refuses(button)
    expect(button).toHaveAttribute('data-tooltip-content', 'Rien à fusionner.')
    fireEvent.click(button)
    expect(confirm).not.toHaveBeenCalled()
    expect(onRun).not.toHaveBeenCalled()
  })

  it('FolderPickerCreate: no name yet, the button says so and makes no folder', () => {
    const onCreated = vi.fn()
    render(
      <FolderPickerCreate
        folder=""
        labels={{
          newFolder: 'Nouveau dossier',
          newFolderName: 'Nom',
          newFolderLabel: 'Nom du dossier',
          create: 'Créer',
          cancel: 'Annuler',
          folderTaken: 'Pris',
          folderFailed: 'Raté',
        }}
        naming
        onNaming={vi.fn()}
        onCreated={onCreated}
        onReread={vi.fn()}
      />,
    )
    const button = screen.getByRole('button', { name: 'Créer' })
    refuses(button)
    expect(button).toHaveAttribute('data-tooltip-content', 'Écrivez d’abord un nom.')
    fireEvent.click(button)
    expect(onCreated).not.toHaveBeenCalled()
  })
})

describe('a refused click and press stay with the button', () => {
  it.each([
    ['Button', Button],
    ['WindowButton', WindowButton],
  ])('%s: neither bubbles nor reaches its own press handlers', (_name, Component) => {
    const outer = vi.fn()
    const own = vi.fn()
    render(
      <div onClick={outer} onPointerDown={outer} onKeyDown={outer}>
        <Component disabled onClick={own} onPointerDown={own} onKeyDown={own}>
          Mesurer
        </Component>
      </div>,
    )
    const button = screen.getByRole('button', { name: 'Mesurer' })
    fireEvent.click(button)
    fireEvent.pointerDown(button)
    fireEvent.keyDown(button, { key: 'Enter' })
    expect(own).not.toHaveBeenCalled()
    expect(outer).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'click' }))
  })

  it.each([
    ['Button', Button],
    ['WindowButton', WindowButton],
  ])('%s: an enabled one passes its press handlers through', (_name, Component) => {
    const own = vi.fn()
    render(
      <Component onPointerDown={own} onKeyDown={own}>
        Mesurer
      </Component>,
    )
    const button = screen.getByRole('button', { name: 'Mesurer' })
    fireEvent.pointerDown(button)
    fireEvent.keyDown(button, { key: 'Enter' })
    expect(own).toHaveBeenCalledTimes(2)
  })
})
