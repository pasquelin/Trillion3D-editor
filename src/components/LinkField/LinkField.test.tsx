// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { fireEvent, render, screen, waitFor } from '@/testing/library-fixtures'
import userEvent from '@/testing/userEvent-fixtures'
import { describe, expect, it, vi } from 'vitest'
import { PICTURES, type Asset, type AssetType } from '@shared/domain/asset'
import { ASSET_MIME } from '@/features/content/assetDrag'
import { startAssetDrag } from '@/helpers/assetDrag'
import { dragTransfer } from '@/helpers/drag-fixtures'
import { LinkField, type LinkFieldProps } from './LinkField'
import type { LinkOption } from './linkOption'

/**
 * Ported from AI Desktop Studio's `LinkField.test.tsx`, on the editor's assets: a project file
 * whose path is its id, of the editor's kinds (`texture` for ADS's `image`), its picture the one
 * `useThumbnail` serves under `/@project/` where ADS serves it over `ai-desktop-studio://`. There
 * is no catalogue to fill before a drop: the drag names the file itself.
 */
const OPTIONS: LinkOption[] = [
  { id: 'tex-1', name: 'Brick' },
  { id: 'tex-2', name: 'Rust' },
]

/** The picture of each file, as `useThumbnail` answers it: here, its id under `/@project/`. */
vi.mock('@/features/content/useThumbnail', () => ({
  useThumbnail: (path: string) => (path ? `http://localhost/@project/${path}` : undefined),
}))

/** What the drag carries — the project file itself. */
const DROPPED: Asset = { id: 'Images/moss.png', name: 'moss.png', type: 'texture' }

function dragging(type: AssetType): DataTransfer {
  const dataTransfer = dragTransfer()
  startAssetDrag({ dataTransfer }, { id: DROPPED.id, type })
  return dataTransfer
}

/** The field with everything a case does not vary already answered. */
function Slot(props: Partial<LinkFieldProps> & Pick<LinkFieldProps, 'value' | 'onChange'>) {
  return (
    <LinkField
      label="Texture"
      options={OPTIONS}
      emptyLabel="Aucune"
      missingLabel="Introuvable"
      clearLabel="Retirer la texture"
      clearHint="Vide ce slot"
      {...props}
    />
  )
}

function renderField(value: string | null = null, options = OPTIONS) {
  const onChange = vi.fn()
  render(<Slot value={value} onChange={onChange} options={options} />)
  return { onChange, select: screen.getByRole('combobox') }
}

/** The field, and the surface a drop lands on — its outermost element. */
function renderSlot(props: Partial<LinkFieldProps> & Pick<LinkFieldProps, 'onChange'>) {
  const { container } = render(<Slot value={null} {...props} />)
  return container.firstElementChild as Element
}

const OPEN = { label: 'Ouvrir', hint: 'Ouvre la texture', run: () => {} }
const PRESS = { label: 'Choisir', hint: 'Choisir une autre image', run: () => {} }
const BROWSE = { label: 'Parcourir', hint: 'Choisir dans tout le projet', run: () => {} }

describe('LinkField with pictures', () => {
  it('shows each file beside its picture, its path in the tooltip', () => {
    render(<Slot value={null} onChange={vi.fn()} files />)

    fireEvent.click(screen.getByLabelText('Texture'))

    const row = screen.getByText('Rust').closest('[role="menuitemradio"]')
    expect(row?.querySelector('img')).toHaveAttribute('src', 'http://localhost/@project/tex-2')
    expect(row).toHaveAttribute('data-tooltip-content', 'tex-2')
  })
})

describe('LinkField', () => {
  /**
   * The name sits in the shared label column, like every other attribute of the panel. It used to
   * ride under the value as a subtitle, which put this row's picture where no other row had one.
   */
  it('names itself in the column every property line uses', () => {
    renderField('tex-2')

    expect(screen.getByLabelText('Texture')).toBe(screen.getByRole('combobox'))
  })

  it('says the slot is empty rather than showing nothing', () => {
    const { select } = renderField(null)

    expect(select).toHaveValue('')
    expect(screen.getByRole('option', { name: 'Aucune' })).toBeInTheDocument()
  })

  it('names what the slot holds', () => {
    renderField('tex-2')

    expect(screen.getByRole('combobox')).toHaveValue('tex-2')
  })

  it('reports the identifier of what was picked, never the picture', () => {
    const { onChange, select } = renderField()

    fireEvent.change(select, { target: { value: 'tex-1' } })

    expect(onChange).toHaveBeenCalledWith('tex-1')
  })

  it('empties the slot through the same list', () => {
    const { onChange, select } = renderField('tex-1')

    fireEvent.change(select, { target: { value: '' } })

    expect(onChange).toHaveBeenCalledWith(null)
  })

  it('clears the slot from the row itself', async () => {
    const onChange = vi.fn()
    render(<Slot value="tex-1" onChange={onChange} />)

    await userEvent.click(screen.getByRole('button', { name: /Retirer la texture/ }))

    expect(onChange).toHaveBeenCalledWith(null)
  })

  /**
   * Drawn but inert while there is nothing to clear, since 2026-08-19: the button appearing with
   * the first picture chosen used to narrow the select the pointer was still over.
   */
  it('holds the clear button in place, disabled, while the slot is empty', () => {
    render(<Slot value={null} onChange={vi.fn()} />)

    expect(screen.getByRole('button', { name: /Retirer la texture/ })).toHaveAttribute(
      'aria-disabled',
      'true',
    )
  })

  /**
   * A `<select>` handed a value none of its options carries falls back to the FIRST one, silently.
   * A material pointing at a deleted texture therefore came out reading as whatever sat at the top
   * of the list — so the missing id is listed as its own entry, and disabled.
   */
  it('says so when it points at something the project no longer holds', () => {
    renderField('tex-gone')

    const missing = screen.getByRole('option', { name: 'Introuvable' })

    expect(screen.getByRole('combobox')).toHaveValue('tex-gone')
    expect(missing).toBeDisabled()
  })

  /** No empty entry and no cross: a caption has to be set in SOMETHING — see `FontField`. */
  it('offers no empty state to a link that cannot have one', () => {
    render(<Slot value="tex-1" onChange={vi.fn()} emptyLabel={undefined} />)

    expect(screen.queryByRole('option', { name: 'Aucune' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Retirer la texture/ })).not.toBeInTheDocument()
  })

  // Several actors, each its own picture: naming the first one's, or « none », would be false.
  it('names no choice where it is told what to read instead', () => {
    render(<Slot value={null} onChange={vi.fn()} unnamedLabel="Valeurs multiples" />)

    const unnamed = screen.getByRole('option', { name: 'Valeurs multiples' })
    expect(unnamed).toHaveProperty('selected', true)
    expect(unnamed).toBeDisabled()
  })

  it('offers the whole project only where the caller can show it', () => {
    render(<Slot value={null} onChange={vi.fn()} browse={BROWSE} />)

    expect(screen.getByRole('button', { name: /Parcourir/ })).toBeInTheDocument()
  })

  it('draws no browse button where nothing would answer it', () => {
    render(<Slot value={null} onChange={vi.fn()} />)

    expect(screen.queryByRole('button', { name: /Parcourir/ })).not.toBeInTheDocument()
  })

  describe('the picture the slot holds', () => {
    it('takes an asset dragged onto the row', async () => {
      const onChange = vi.fn()
      const row = renderSlot({ onChange, accepts: PICTURES })

      fireEvent.drop(row, { dataTransfer: dragging('texture') })

      await waitFor(() => expect(onChange).toHaveBeenCalledWith(DROPPED.id))
    })

    // Which kinds a row welcomes, and what it draws while one flies over it, belong to
    // `AssetDropTarget`. What this one owns is only whether the field mounts one at all —
    // undroppable where a drop means nothing, as `FontField` is.
    it('takes nothing at all where the caller named no kind', () => {
      const onChange = vi.fn()
      const row = renderSlot({ onChange })

      fireEvent.drop(row, { dataTransfer: dragging('texture') })

      expect(onChange).not.toHaveBeenCalled()
    })

    // The studio's one gesture for opening, shared with the explorer and the asset browser.
    it('opens what it holds on a double-click of its picture', async () => {
      const run = vi.fn()
      render(<Slot value="tex-1" onChange={vi.fn()} open={{ ...OPEN, run }} />)

      await userEvent.dblClick(screen.getByRole('button', { name: 'Ouvrir' }))

      expect(run).toHaveBeenCalled()
    })

    it('opens what it holds on a double-click of its selected value', async () => {
      const run = vi.fn()
      render(<Slot value="tex-1" onChange={vi.fn()} open={{ ...OPEN, run }} />)

      await userEvent.dblClick(screen.getByRole('combobox'))

      expect(run).toHaveBeenCalledOnce()
    })

    // A focus stop that leads nowhere is one more Tab to cross for nothing.
    it('offers nothing to open while the slot is empty', () => {
      render(<Slot value={null} onChange={vi.fn()} open={OPEN} />)

      expect(screen.queryByRole('button', { name: 'Ouvrir' })).not.toBeInTheDocument()
    })

    it('lets an empty slot choose its first picture from its thumbnail', async () => {
      const pick = vi.fn()
      render(<Slot value={null} onChange={vi.fn()} press={{ ...PRESS, run: pick }} open={OPEN} />)

      await userEvent.click(screen.getByRole('button', { name: 'Choisir' }))

      expect(pick).toHaveBeenCalledOnce()
    })

    it('does not try to open a missing picture on a double-click', async () => {
      const pick = vi.fn()
      const open = vi.fn()
      render(
        <Slot
          value="tex-gone"
          onChange={vi.fn()}
          press={{ ...PRESS, run: pick }}
          open={{ ...OPEN, run: open }}
        />,
      )

      await userEvent.dblClick(screen.getByRole('button', { name: 'Choisir' }))

      expect(pick).toHaveBeenCalledOnce()
      expect(open).not.toHaveBeenCalled()
    })

    /** A document outlives the picture it points at: nothing rewrites a material on deletion. */
    it('offers nothing to open for an id the project no longer holds', () => {
      render(<Slot value="tex-gone" onChange={vi.fn()} open={OPEN} />)

      expect(screen.queryByRole('button', { name: 'Ouvrir' })).not.toBeInTheDocument()
    })

    // Twenty-eight pixels do not tell a normal map from an albedo.
    it('shows the picture large once the pointer has rested on it', async () => {
      render(<Slot value="tex-1" onChange={vi.fn()} open={OPEN} />)

      fireEvent.pointerEnter(screen.getByRole('button', { name: 'Ouvrir' }))

      await waitFor(() =>
        expect(screen.getByRole('img', { name: 'Brick' })).toHaveAttribute(
          'src',
          'http://localhost/@project/tex-1',
        ),
      )
    })

    // A sky document has no picture of its own: the slot shows the one it hangs.
    it('shows the picture of the file it names in place of the one it holds', async () => {
      render(<Slot value="tex-1" onChange={vi.fn()} open={OPEN} picturePath="Images/dusk.png" />)

      fireEvent.pointerEnter(screen.getByRole('button', { name: 'Ouvrir' }))

      await waitFor(() =>
        expect(screen.getByRole('img', { name: 'Brick' })).toHaveAttribute(
          'src',
          'http://localhost/@project/Images/dusk.png',
        ),
      )
    })

    /** Opening on every crossing would flash over a stack of five slots on the way down. */
    it('shows nothing for a pointer merely passing over it', async () => {
      render(<Slot value="tex-1" onChange={vi.fn()} open={OPEN} />)
      const picture = screen.getByRole('button', { name: 'Ouvrir' })

      fireEvent.pointerEnter(picture)
      fireEvent.pointerLeave(picture)
      await new Promise(settle => setTimeout(settle, 600))

      expect(screen.queryByRole('img', { name: 'Brick' })).not.toBeInTheDocument()
    })

    /**
     * The single press waits out the window a second click could land in — without that, a
     * double-click meant for the editor put the picker on screen first.
     */
    it('presses on a single click and opens on a double one, never both', async () => {
      const pick = vi.fn()
      const open = vi.fn()
      render(
        <Slot
          value="tex-1"
          onChange={vi.fn()}
          press={{ ...PRESS, run: pick }}
          open={{ ...OPEN, run: open }}
        />,
      )
      const picture = screen.getByRole('button', { name: 'Choisir' })

      await userEvent.dblClick(picture)
      expect(open).toHaveBeenCalledTimes(1)
      // The whole point: the deferred press was cancelled rather than fired before the opening.
      await new Promise(settle => setTimeout(settle, 400))
      expect(pick).not.toHaveBeenCalled()

      await userEvent.click(picture)
      await waitFor(() => expect(pick).toHaveBeenCalledTimes(1))
    })

    // The press names the button where a slot offers both: it is the gesture a hand reaches for
    // first, and the tooltip is where the other one is spelled out.
    it('names the press after the single click where a slot offers both', () => {
      render(<Slot value="tex-1" onChange={vi.fn()} press={PRESS} open={OPEN} />)

      expect(screen.getByRole('button', { name: 'Choisir' })).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Ouvrir' })).toBeNull()
    })

    // A slot that simply stayed empty while a library picture was being fetched read as a drop
    // that had failed.
    it('says the picture is on its way while it is being fetched', () => {
      render(<Slot value="tex-1" onChange={vi.fn()} busy busyLabel="Téléchargement" />)

      expect(screen.getByRole('status', { name: 'Téléchargement' })).toBeInTheDocument()
    })
  })
})

describe('LinkField waiting on something else', () => {
  const WAIT = 'Montez d’abord « Vernis » au-dessus de 0.'
  const browse = { label: 'Parcourir', hint: 'Choisit un fichier', run: vi.fn() }

  it('takes neither a drop nor a clear, and says why on both its buttons', () => {
    const onChange = vi.fn()
    render(
      <Slot value="tex-1" onChange={onChange} accepts={PICTURES} browse={browse} waiting={WAIT} />,
    )
    const box = screen.getByRole('combobox', { name: 'Texture' })
    expect(box).toHaveAttribute('aria-disabled', 'true')
    fireEvent.drop(box, { dataTransfer: dragging('texture') })
    expect(onChange).not.toHaveBeenCalled()

    const clear = screen.getByRole('button', { name: 'Retirer la texture' })
    expect(clear.closest('[inert]')).not.toBeNull()
    expect(screen.getAllByRole('group', { name: WAIT })).toHaveLength(2)
  })

  // A drag that names no kind gets past the target's own refusal: the slot itself must drop it.
  it('fills nothing from a drag that announces no kind, which it takes when it acts', async () => {
    const kindless = () => {
      const dataTransfer = dragTransfer()
      dataTransfer.setData(ASSET_MIME, JSON.stringify({ path: DROPPED.id, kind: 'texture' }))
      return dataTransfer
    }
    const refused = vi.fn()
    const { unmount } = render(
      <Slot value="tex-1" onChange={refused} accepts={PICTURES} waiting={WAIT} />,
    )
    fireEvent.drop(screen.getByRole('combobox', { name: 'Texture' }), { dataTransfer: kindless() })
    await Promise.resolve()
    expect(refused).not.toHaveBeenCalled()
    unmount()

    const taken = vi.fn()
    render(<Slot value="tex-1" onChange={taken} accepts={PICTURES} />)
    fireEvent.drop(screen.getByRole('combobox', { name: 'Texture' }), { dataTransfer: kindless() })
    await waitFor(() => expect(taken).toHaveBeenCalledWith(DROPPED.id))
  })

  it('opens no menu', () => {
    render(<Slot value="tex-1" onChange={vi.fn()} browse={browse} waiting={WAIT} />)
    fireEvent.contextMenu(screen.getByRole('combobox', { name: 'Texture' }))
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('draws no group at all while it acts', () => {
    render(<Slot value="tex-1" onChange={vi.fn()} browse={browse} />)
    expect(screen.getByRole('combobox', { name: 'Texture' })).not.toHaveAttribute('aria-disabled')
    expect(screen.getByRole('button', { name: 'Retirer la texture' }).closest('[inert]')).toBeNull()
  })
})
