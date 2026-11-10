// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { act, fireEvent, render, screen, waitFor } from '@/testing/library-fixtures'
import userEvent from '@/testing/userEvent-fixtures'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PICTURES, type Asset, type AssetType } from '@shared/domain/asset'
import { useContentStore } from '@/features/content/contentStore'
import { ASSET_MIME } from '@/features/content/assetDrag'
import { startAssetDrag } from '@/helpers/assetDrag'
import { dragTransfer } from '@/helpers/drag-fixtures'
import { AssetField, type AssetFieldProps } from './AssetField'

/**
 * Ported from AI Desktop Studio's `LinkField.test.tsx`, on the editor's assets: a project file
 * whose path is its id, of the editor's kinds (`texture` for ADS's `image`), its picture the one
 * `useThumbnail` serves under `/@project/`. There is no catalogue to fill before a drop: the drag
 * names the file itself. The words are French, from the bundle.
 */
const FILES = ['Images/Brick.png', 'Images/Rust.png']

/** The picture of each file, as `useThumbnail` answers it: here, its id under `/@project/`. */
vi.mock('@/features/content/useThumbnail', () => ({
  useThumbnail: (path: string) => (path ? `http://localhost/@project/${path}` : undefined),
}))

/** What `files.reveal` and `files.open` are asked, as an agent would run them. */
const acted = vi.hoisted(() => vi.fn())
vi.mock('@/core/actions/registry', async importOriginal => ({
  ...(await importOriginal<typeof import('@/core/actions/registry')>()),
  act: acted,
}))

/** What the drag carries — the project file itself. */
const DROPPED: Asset = { id: 'Images/moss.png', name: 'moss.png', type: 'texture' }
/** The files of a field that offers the one dropped. */
const WITH_DROPPED = [...FILES, DROPPED.id]

function dragging(type: AssetType): DataTransfer {
  const dataTransfer = dragTransfer()
  startAssetDrag({ dataTransfer }, { id: DROPPED.id, type })
  return dataTransfer
}

type Given = Partial<AssetFieldProps> & Pick<AssetFieldProps, 'value'>

/** The field with everything a case does not vary already answered. */
function Field(props: Given) {
  return <AssetField label="Texture" accepts={PICTURES} files={FILES} {...props} />
}

function renderField(props: Given) {
  const onChange = vi.fn()
  const view = render(<Field onChange={onChange} {...props} />)
  return { onChange, box: screen.getByRole('combobox', { name: 'Texture' }), ...view }
}

beforeEach(() => {
  acted.mockReset()
  useContentStore.setState({ selection: [] })
})
afterEach(() => localStorage.clear())

describe('the asset field', () => {
  // The name sits in the shared label column, like every other attribute of the panel.
  it('names itself in the column every property line uses', () => {
    const { box } = renderField({ value: 'Images/Rust.png' })

    expect(screen.getByLabelText('Texture')).toBe(box)
  })

  it('shows the name of the file held, its path in the tooltip', () => {
    const { box } = renderField({ value: 'Images/Rust.png' })

    expect(box).toHaveTextContent('Rust.png')
    expect(box.getAttribute('data-tooltip-content')).toContain('Images/Rust.png')
  })

  it('says it is empty rather than showing nothing', () => {
    const { box } = renderField({ value: null })

    expect(box).toHaveTextContent('Aucun')
  })

  /**
   * A document outlives the file it points at: nothing rewrites a material on deletion. The path
   * stays, named and said missing, never silently replaced by another file of the list.
   */
  it('names a file the project no longer holds, and says it is missing', () => {
    const { box } = renderField({ value: 'Images/Gone.png' })

    expect(box).toHaveTextContent('Gone.png (introuvable)')
  })

  // Several actors, each its own picture: naming the first one's, or « none », would be false.
  it('names no choice where it is told what to read instead', () => {
    const { box } = renderField({ value: null, unnamedLabel: 'Valeurs multiples' })

    expect(box).toHaveTextContent('Valeurs multiples')
  })

  it('opens its list on a press, each file beside its picture', async () => {
    const { box } = renderField({ value: null })

    await userEvent.click(box)

    const row = await screen.findByRole('menuitemradio', { name: 'Rust.png' })
    expect(row.querySelector('img')).toHaveAttribute(
      'src',
      'http://localhost/@project/Images/Rust.png',
    )
    expect(row.getAttribute('data-tooltip-content')).toContain('Images/Rust.png')
  })

  it('reports the path of what was picked, and closes', async () => {
    const { box, onChange } = renderField({ value: null })

    await userEvent.click(box)
    await userEvent.click(await screen.findByRole('menuitemradio', { name: 'Brick.png' }))

    expect(onChange).toHaveBeenCalledWith('Images/Brick.png')
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('empties itself through « None » at the head of its list', async () => {
    const { box, onChange } = renderField({ value: 'Images/Brick.png' })

    await userEvent.click(box)
    await userEvent.click(await screen.findByRole('menuitemradio', { name: 'Aucun' }))

    expect(onChange).toHaveBeenCalledWith(null)
  })

  /** A start scene, a brush's picture: a field that has to hold something offers no « None ». */
  it('offers no emptying where it cannot be empty', async () => {
    const { box } = renderField({ value: 'Images/Brick.png', clearable: false })

    await userEvent.click(box)

    await screen.findByRole('menuitemradio', { name: 'Brick.png' })
    expect(screen.queryByRole('menuitemradio', { name: 'Aucun' })).toBeNull()
  })

  it('lists the files picked lately first', async () => {
    const { box, unmount } = renderField({ value: null })
    await userEvent.click(box)
    await userEvent.click(await screen.findByRole('menuitemradio', { name: 'Rust.png' }))
    unmount()

    const again = renderField({ value: null })
    await userEvent.click(again.box)

    const rows = await screen.findAllByRole('menuitemradio')
    expect(rows.map(row => row.textContent)).toEqual(['Aucun', 'Rust.png', 'Brick.png'])
    expect(screen.getByText('Récents')).toBeInTheDocument()
  })
})

describe('the keys of the asset field', () => {
  it('searches what is typed on the field, the arrows move, Enter picks', async () => {
    const { box, onChange } = renderField({ value: null })

    box.focus()
    await userEvent.keyboard('r')

    const search = await screen.findByRole('searchbox')
    expect(search).toHaveValue('r')
    expect(search).toHaveFocus()
    // « r » is in both names and both paths: both stay, the first lit.
    await userEvent.keyboard('ust')
    expect(screen.queryByRole('menuitemradio', { name: 'Brick.png' })).toBeNull()
    await userEvent.keyboard('{Enter}')

    expect(onChange).toHaveBeenCalledWith('Images/Rust.png')
  })

  it('walks the rows with the arrows, from the one held', async () => {
    const { box, onChange } = renderField({ value: 'Images/Brick.png' })

    await userEvent.click(box)
    await screen.findByRole('searchbox')
    await userEvent.keyboard('{ArrowDown}{Enter}')

    expect(onChange).toHaveBeenCalledWith('Images/Rust.png')
  })

  it('closes on Escape, picking nothing, the keys back on the field', async () => {
    const { box, onChange } = renderField({ value: null })

    await userEvent.click(box)
    await screen.findByRole('searchbox')
    await userEvent.keyboard('{Escape}')

    await waitFor(() => expect(screen.queryByRole('searchbox')).toBeNull())
    expect(onChange).not.toHaveBeenCalled()
    expect(box).toHaveFocus()
  })
})

describe('the buttons of the asset field', () => {
  it('shows the file held in the Content Browser, through files.reveal', async () => {
    renderField({ value: 'Images/Rust.png' })

    await userEvent.click(
      screen.getByRole('button', { name: 'Montrer dans le Navigateur de contenu' }),
    )

    expect(acted).toHaveBeenCalledWith('files.reveal', { path: 'Images/Rust.png' }, 'ui')
  })

  it('opens the file held in its tab, through files.open', async () => {
    renderField({ value: 'Images/Rust.png' })

    await userEvent.click(screen.getByRole('button', { name: 'Ouvrir' }))

    expect(acted).toHaveBeenCalledWith('files.open', { path: 'Images/Rust.png' }, 'ui')
  })

  // The studio's one gesture for opening, shared with the Content Browser.
  it('opens the file held on a double-click of its picture', async () => {
    renderField({ value: 'Images/Rust.png' })

    await userEvent.dblClick(screen.getByRole('button', { name: 'Choisir un fichier' }))

    expect(acted).toHaveBeenCalledWith('files.open', { path: 'Images/Rust.png' }, 'ui')
  })

  it('greys showing and opening while it holds nothing, saying why', () => {
    renderField({ value: null })

    const reveal = screen.getByRole('button', { name: 'Montrer dans le Navigateur de contenu' })
    expect(reveal).toHaveAttribute('aria-disabled', 'true')
    expect(reveal.getAttribute('data-tooltip-content')).toContain('ne tient aucun fichier')
    expect(screen.getByRole('button', { name: 'Ouvrir' })).toHaveAttribute('aria-disabled', 'true')
  })

  it('greys showing and opening a file the project no longer holds', () => {
    renderField({ value: 'Images/Gone.png' })

    const open = screen.getByRole('button', { name: 'Ouvrir' })
    expect(open).toHaveAttribute('aria-disabled', 'true')
    expect(open.getAttribute('data-tooltip-content')).toContain('n’est plus dans le projet')
  })

  it('takes the file picked in the Content Browser', async () => {
    const { onChange } = renderField({ value: null })
    act(() => useContentStore.setState({ selection: ['Images/Rust.png'] }))

    await userEvent.click(screen.getByRole('button', { name: 'Utiliser la sélection' }))

    expect(onChange).toHaveBeenCalledWith('Images/Rust.png')
  })

  // The Content Browser shows a compiled model as its folder; a scene names its manifest.
  it('takes a compiled model picked as its folder by its manifest', async () => {
    const manifest = 'Models/Hero/native/full/manifest.json'
    const { onChange } = renderField({ value: null, accepts: ['model'], files: [manifest] })
    act(() => useContentStore.setState({ selection: ['Models/Hero'] }))

    await userEvent.click(screen.getByRole('button', { name: 'Utiliser la sélection' }))

    expect(onChange).toHaveBeenCalledWith(manifest)
  })

  it('greys taking a pick it does not take, saying why', () => {
    renderField({ value: null })
    act(() => useContentStore.setState({ selection: ['Scripts/Spin.ts'] }))

    const take = screen.getByRole('button', { name: 'Utiliser la sélection' })
    expect(take).toHaveAttribute('aria-disabled', 'true')
    expect(take.getAttribute('data-tooltip-content')).toContain('n’est pas un fichier que ce champ')
  })

  it('greys taking while nothing is picked in the Content Browser', () => {
    renderField({ value: null })

    const take = screen.getByRole('button', { name: 'Utiliser la sélection' })
    expect(take.getAttribute('data-tooltip-content')).toContain('Sélectionnez d’abord')
  })

  it('opens a choice of no file through what its host says', async () => {
    const run = vi.fn()
    renderField({
      value: 'Models/Car.glb#images/2.png',
      extras: [{ id: 'Models/Car.glb#images/2.png', name: 'Car.glb › 2', file: false }],
      open: { label: 'Peindre', hint: 'Ouvre l’image dans l’éditeur d’image', run },
    })

    await userEvent.click(screen.getByRole('button', { name: 'Peindre' }))

    expect(run).toHaveBeenCalled()
    expect(
      screen.getByRole('button', { name: 'Montrer dans le Navigateur de contenu' }),
    ).toHaveAttribute('aria-disabled', 'true')
  })

  // A picture inside a model: no file of the project, shown nowhere, opened all the same.
  it('opens a choice of no file that opens, through files.open', async () => {
    const image = 'Models/Car.glb#images/2.png'
    renderField({
      value: image,
      extras: [{ id: image, name: 'Car.glb › 2', file: false, opens: true }],
    })

    await userEvent.click(screen.getByRole('button', { name: 'Ouvrir' }))

    expect(acted).toHaveBeenCalledWith('files.open', { path: image }, 'ui')
    expect(
      screen.getByRole('button', { name: 'Montrer dans le Navigateur de contenu' }),
    ).toHaveAttribute('aria-disabled', 'true')
  })

  it('opens through files.open under its host’s words, where its host gives no way', async () => {
    renderField({ value: 'Images/Rust.png', open: { label: 'Peindre', hint: 'Ouvre l’image' } })

    await userEvent.click(screen.getByRole('button', { name: 'Peindre' }))

    expect(acted).toHaveBeenCalledWith('files.open', { path: 'Images/Rust.png' }, 'ui')
  })

  it('makes a new file for itself from the foot of its list', async () => {
    const run = vi.fn()
    const { box } = renderField({
      value: null,
      create: [{ label: 'Nouvelle image', hint: 'Peint une image pour ce champ', run }],
    })

    await userEvent.click(box)
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Nouvelle image' }))

    expect(run).toHaveBeenCalled()
  })

  it('puts the value back through its Reset, where the host draws one', async () => {
    const onReset = vi.fn()
    renderField({ value: 'Images/Rust.png', resettable: true, onReset })

    await userEvent.click(screen.getByRole('button', { name: 'Revenir à la valeur par défaut' }))

    expect(onReset).toHaveBeenCalled()
  })
})

describe('a drop on the asset field', () => {
  it('takes an asset dragged onto the row', async () => {
    const { container, onChange } = renderField({ value: null, files: WITH_DROPPED })

    fireEvent.drop(container.firstElementChild as Element, { dataTransfer: dragging('texture') })

    await waitFor(() => expect(onChange).toHaveBeenCalledWith(DROPPED.id))
  })

  // A host listing its own files — a material type, a section's clips — offers those alone.
  it('takes no file its host does not offer', async () => {
    const { container, onChange } = renderField({ value: null })

    fireEvent.drop(container.firstElementChild as Element, { dataTransfer: dragging('texture') })
    // The drop lands once its asset is read: given the time the one taken above lands in.
    await new Promise(resolve => setTimeout(resolve, 20))

    expect(onChange).not.toHaveBeenCalled()
  })

  // A filter holds for a drop as for the list and ←: a declaration file is no script to run. A file
  // it keeps lands even before the listing shows it — one the drop has just imported.
  it('takes no file its filter leaves out, and one it keeps though not listed yet', async () => {
    const jpegs = renderField({
      value: null,
      files: undefined,
      only: { key: 'test:jpeg', keep: path => path.endsWith('.jpg') },
    })
    fireEvent.drop(jpegs.container.firstElementChild as Element, {
      dataTransfer: dragging('texture'),
    })
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(jpegs.onChange).not.toHaveBeenCalled()
    jpegs.unmount()

    const pngs = renderField({
      value: null,
      files: undefined,
      only: { key: 'test:png', keep: path => path.endsWith('.png') },
    })
    fireEvent.drop(pngs.container.firstElementChild as Element, {
      dataTransfer: dragging('texture'),
    })
    await waitFor(() => expect(pngs.onChange).toHaveBeenCalledWith(DROPPED.id))
  })

  // A field that only shows what it holds — one picture of a model — is no target, and no list.
  it('takes nothing where it only shows what it holds', async () => {
    render(<Field value="Images/Rust.png" />)
    const box = screen.getByRole('combobox', { name: 'Texture' })

    await userEvent.click(box)

    expect(screen.queryByRole('searchbox')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Utiliser la sélection' })).toBeNull()
  })
})

describe('the asset field waiting on something else', () => {
  const WAIT = 'Montez d’abord « Vernis » au-dessus de 0.'

  it('takes neither a drop nor a pick, and says why', async () => {
    const { box, onChange } = renderField({ value: 'Images/Rust.png', waiting: WAIT })

    expect(box).toHaveAttribute('aria-disabled', 'true')
    fireEvent.drop(box, { dataTransfer: dragging('texture') })
    await userEvent.click(box)

    expect(screen.queryByRole('searchbox')).toBeNull()
    expect(onChange).not.toHaveBeenCalled()
    expect(screen.getAllByRole('group', { name: WAIT })).toHaveLength(2)
  })

  // A drag that names no kind gets past the target's own refusal: the field itself must drop it.
  it('fills nothing from a drag that announces no kind, which it takes when it acts', async () => {
    const kindless = () => {
      const dataTransfer = dragTransfer()
      dataTransfer.setData(ASSET_MIME, JSON.stringify({ path: DROPPED.id, kind: 'texture' }))
      return dataTransfer
    }
    const refused = renderField({ value: 'Images/Rust.png', waiting: WAIT })
    fireEvent.drop(refused.box, { dataTransfer: kindless() })
    await Promise.resolve()
    expect(refused.onChange).not.toHaveBeenCalled()
    refused.unmount()

    const taken = renderField({ value: 'Images/Rust.png', files: WITH_DROPPED })
    fireEvent.drop(taken.box, { dataTransfer: kindless() })
    await waitFor(() => expect(taken.onChange).toHaveBeenCalledWith(DROPPED.id))
  })

  it('opens no menu', () => {
    const { box } = renderField({ value: 'Images/Rust.png', waiting: WAIT })

    fireEvent.contextMenu(box)

    expect(screen.queryByRole('menu')).toBeNull()
  })
})
