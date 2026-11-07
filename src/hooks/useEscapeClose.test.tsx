// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { mdiDotsHorizontal } from '@mdi/js'
import { flushSync } from 'react-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ContextMenu } from '@/components/ContextMenu'
import { MenuButton } from '@/components/MenuButton'
import { MenuRow } from '@/components/MenuRow'
import { ModalWindow } from '@/components/ModalWindow'
import { HINT_RIGHT, TIP_LEFT } from '@/helpers/tooltip'
import { useContextMenu } from '@/hooks/useContextMenu'
import { render, screen } from '@/testing/library-fixtures'
import userEvent from '@/testing/userEvent-fixtures'

/**
 * Escape belongs to the innermost thing open: a menu raised inside a window closes, and the window
 * stays for the next press.
 *
 * The defect only a browser showed: a menu closes from its own `document` listener, and a browser
 * runs a microtask checkpoint after each listener of a TRUSTED event, so React had committed the
 * close — and dropped the menu from the register — before the window's own listener asked whether
 * one was open. jsdom dispatches from script and never runs that checkpoint; `checkpoint` below,
 * registered right after the menu's listener, stands in for it.
 */

const SIZE = { width: 600, height: 400, minWidth: 300, minHeight: 200 }

function Harness({ onClose }: { onClose: () => void }) {
  const menu = useContextMenu()
  return (
    <ModalWindow title="Fenêtre" size={SIZE} onClose={onClose}>
      <MenuButton
        icon={mdiDotsHorizontal}
        label="Actions"
        description="Ce qu’on peut faire ici"
        tooltip={TIP_LEFT}
        variant="header"
        rowCount={2}
        opensOnClick
        rows={close => (
          <>
            <MenuRow label="Un" tip={HINT_RIGHT('Le premier')} onSelect={close} />
            <MenuRow label="Deux" tip={HINT_RIGHT('Le second')} onSelect={close} />
          </>
        )}
      />
      <p onContextMenu={menu.open}>Zone</p>
      {menu.at && (
        <ContextMenu at={menu.at} onClose={menu.close}>
          <MenuRow label="Trois" tip={HINT_RIGHT('Le troisième')} onSelect={menu.close} />
        </ContextMenu>
      )}
    </ModalWindow>
  )
}

const checkpoint = (): void => flushSync(() => undefined)

afterEach(() => document.removeEventListener('keydown', checkpoint))

describe('Escape in a window that holds a menu', () => {
  it.each([
    ['its ⋯ flyout', () => userEvent.click(screen.getByRole('button', { name: 'Actions' }))],
    [
      'its right-click menu',
      () => userEvent.pointer({ target: screen.getByText('Zone'), keys: '[MouseRight]' }),
    ],
  ])('closes %s first, and the window on the next press', async (_menu, openMenu) => {
    const onClose = vi.fn()
    render(<Harness onClose={onClose} />)
    await openMenu()
    expect(screen.getByRole('menu')).toBeInTheDocument()
    document.addEventListener('keydown', checkpoint)

    await userEvent.keyboard('{Escape}')

    expect(screen.queryByRole('menu')).toBeNull()
    expect(onClose).not.toHaveBeenCalled()

    await userEvent.keyboard('{Escape}')

    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
