// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { act, fireEvent, render, screen, waitFor } from '@/testing/library-fixtures'
import userEvent from '@/testing/userEvent-fixtures'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mdiFileClockOutline as LAST } from '@mdi/js'
import { PICTURES, SCENES, type Asset, type AssetType } from '@shared/domain/asset'
import { FIELD_GAP } from '@/components/panelStyles'
import { SELECT_BOX } from '@/components/styles'
import { useContentStore } from '@/features/content/contentStore'
import { KIND_ICON } from '@/features/content/kindStyle'
import { ASSET_MIME } from '@/features/content/assetDrag'
import { startAssetDrag } from '@/helpers/assetDrag'
import { dragTransfer } from '@/helpers/drag-fixtures'
import { i18n } from '@/i18n/i18n'
import { fieldColumnsOf, fieldToolsOf, foldedToolsOf } from '@/testing/fieldColumns-fixtures'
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
  // The field's whole row, which a drop lands on.
  const row = view.container.firstElementChild
  if (!row) throw new Error('the field drew nothing')
  return { onChange, box: screen.getByRole('combobox', { name: 'Texture' }), row, ...view }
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

  // The columns a plain select of its group keeps too: the glyph's box, the room of the tools.
  it('lays out its glyph, its list and its tools in the shared columns', () => {
    const { box } = renderField({ value: 'Images/Rust.png' })

    expect(fieldColumnsOf(box)?.tools).toBe(true)
  })

  // « The scene last opened » is a choice of its own: it wears its glyph, never an empty box.
  it('wears the glyph its host gives its « none », and none while it holds a file', () => {
    const main = 'Scenes/Main.scene.json'
    const scene = (value: string | null) => (
      <AssetField label="Scène" value={value} accepts={SCENES} files={[main]} emptyIcon={LAST} />
    )
    const { rerender } = render(scene(null))
    expect(fieldColumnsOf(screen.getByRole('combobox'))).toEqual({
      glyph: LAST,
      quiet: false,
      tools: true,
    })

    rerender(scene(main))
    expect(fieldColumnsOf(screen.getByRole('combobox'))).toEqual({
      glyph: KIND_ICON.level,
      quiet: false,
      tools: true,
    })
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
    const { row, onChange } = renderField({ value: null, files: WITH_DROPPED })

    fireEvent.drop(row, { dataTransfer: dragging('texture') })

    await waitFor(() => expect(onChange).toHaveBeenCalledWith(DROPPED.id))
  })

  // A host listing its own files — a material type, a section's clips — offers those alone.
  it('takes no file its host does not offer', async () => {
    const { row, onChange } = renderField({ value: null })

    fireEvent.drop(row, { dataTransfer: dragging('texture') })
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
    fireEvent.drop(jpegs.row, { dataTransfer: dragging('texture') })
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(jpegs.onChange).not.toHaveBeenCalled()
    jpegs.unmount()

    const pngs = renderField({
      value: null,
      files: undefined,
      only: { key: 'test:png', keep: path => path.endsWith('.png') },
    })
    fireEvent.drop(pngs.row, { dataTransfer: dragging('texture') })
    await waitFor(() => expect(pngs.onChange).toHaveBeenCalledWith(DROPPED.id))
  })

  // A field that only shows what it holds — one picture of a model — is no target, and no list.
  it('takes nothing where it only shows what it holds', async () => {
    render(<Field value="Images/Rust.png" />)
    const box = screen.getByRole('combobox', { name: 'Texture' })
    act(() => useContentStore.setState({ selection: ['Images/Brick.png'] }))

    await userEvent.click(box)

    expect(screen.queryByRole('searchbox')).toBeNull()
    // Drawn, so the row keeps its neighbours' columns, yet deaf even to a file it would take.
    const take = screen.getByRole('button', { name: 'Utiliser la sélection' })
    expect(take).toHaveAttribute('aria-disabled', 'true')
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

/**
 * A row of a group read one under the other never shows an empty box where its neighbours show a
 * glyph: holding nothing, a field draws the glyph of what it takes, in the quiet ink.
 */
describe('the asset field holding nothing', () => {
  const glyphOf = (props: Given) => {
    const { box, unmount } = renderField(props)
    const columns = fieldColumnsOf(box)
    unmount()
    return columns
  }

  it.each<[string, Given, string]>([
    ['empty, drawn by its kind', { value: null, accepts: ['gui'], look: 'icon' }, KIND_ICON.gui],
    ['empty, drawn by picture', { value: null }, KIND_ICON.texture],
    ['empty, of several kinds', { value: null, accepts: ['skybox', 'texture'] }, KIND_ICON.other],
    [
      'holding several files at once',
      { value: null, accepts: ['gui'], unnamedLabel: '2 interfaces' },
      KIND_ICON.gui,
    ],
    [
      'holding several files, though its « none » has a glyph',
      { value: null, accepts: ['gui'], unnamedLabel: '2 interfaces', emptyIcon: LAST },
      KIND_ICON.gui,
    ],
  ])('draws what it takes, quiet, while %s', (_, props, glyph) => {
    expect(glyphOf(props)).toEqual({ glyph, quiet: true, tools: true })
  })

  it('draws what it holds in full', () => {
    expect(
      glyphOf({ value: 'GUI/HUD.ui.json', accepts: ['gui'], files: ['GUI/HUD.ui.json'] }),
    ).toEqual({ glyph: KIND_ICON.gui, quiet: false, tools: true })
  })
})

/**
 * A file deleted, or the project's index still being read: the field holds a value no choice
 * names. It draws that value's kind, quiet, so the row keeps its neighbours' columns.
 */
describe('the asset field holding what it cannot find', () => {
  const columnsOf = (props: Given) => {
    const { box, unmount } = renderField(props)
    const columns = fieldColumnsOf(box)
    unmount()
    return columns
  }

  it.each<[string, Given, string]>([
    ['a picture gone', { value: 'Images/Gone.png' }, KIND_ICON.texture],
    [
      'an interface gone',
      { value: 'GUI/Gone.ui.json', accepts: ['gui'], files: [] },
      KIND_ICON.gui,
    ],
    ['a value of no kind', { value: 'Idle', accepts: ['model'], look: 'icon' }, KIND_ICON.model],
    ['a value that is no path', { value: '../Out.png' }, KIND_ICON.texture],
  ])('draws its kind, quiet: %s', (_, props, glyph) => {
    expect(columnsOf(props)).toEqual({ glyph, quiet: true, tools: true })
  })
})

/**
 * A model's clips are taken through the models (`accepts`): the host says what the field takes,
 * so the glyph keeps its kind whether a clip is held, none, or one gone.
 */
describe('the asset field told the glyph of what it takes', () => {
  const CLIP = KIND_ICON.animationGraph
  const clip = { id: 'Walk', name: 'Walk', file: false, icon: CLIP }
  const columnsOf = (value: string | null) => {
    const { box, unmount } = renderField({
      value,
      accepts: ['model'],
      files: [],
      extras: [clip],
      look: 'icon',
      acceptsIcon: CLIP,
    })
    const columns = fieldColumnsOf(box)
    unmount()
    return columns
  }

  it('draws it quiet while it holds nothing, or a clip gone', () => {
    expect(columnsOf(null)).toEqual({ glyph: CLIP, quiet: true, tools: true })
    expect(columnsOf('Run')).toEqual({ glyph: CLIP, quiet: true, tools: true })
  })

  it('draws it full while it holds a clip', () => {
    expect(columnsOf('Walk')).toEqual({ glyph: CLIP, quiet: false, tools: true })
  })

  it('draws a clip that is a project’s file as a clip, not as that file’s own kind', () => {
    const motion = { id: 'Animations/Run.glb', name: 'Run', file: true, icon: CLIP }
    const { box, unmount } = renderField({
      value: motion.id,
      accepts: ['model'],
      files: [],
      extras: [motion],
      look: 'icon',
      acceptsIcon: CLIP,
    })
    expect(fieldColumnsOf(box)).toEqual({ glyph: CLIP, quiet: false, tools: true })
    unmount()
  })
})

describe('the tools of the asset field', () => {
  /** The box that lays a tool out beside the others: the first one up that is not `contents`. */
  const spacing = (button: Element) => {
    let box = button.parentElement
    while (box?.classList.contains('contents')) box = box.parentElement
    return [...(box?.classList ?? [])].filter(one => one.startsWith('gap-'))
  }

  // ← 🔍 ↗ sit where the rows beside put them, whether the field acts or waits.
  it('stand as far apart while it waits as while it acts', () => {
    const acting = renderField({ value: 'Images/Rust.png' })
    const apart = fieldToolsOf(acting.box).map(spacing)
    acting.unmount()
    const waiting = renderField({ value: 'Images/Rust.png', waiting: 'Choisissez d’abord.' })

    expect(apart).toHaveLength(3)
    expect(apart[0]).toEqual(FIELD_GAP.split(' '))
    expect(fieldToolsOf(waiting.box).map(spacing)).toEqual(apart)
  })

  // A field that only shows what it holds keeps its three tools, ← greyed with its reason.
  it('draws ← inert on a field that only shows, saying why', () => {
    render(<Field value="Images/Rust.png" />)
    const tools = fieldToolsOf(screen.getByRole('combobox', { name: 'Texture' }))

    expect(tools.map(one => one.getAttribute('aria-label'))).toEqual([
      'Utiliser la sélection',
      'Montrer dans le Navigateur de contenu',
      'Ouvrir',
    ])
    expect(tools[0]).toHaveAttribute('aria-disabled', 'true')
    expect(tools[0]?.getAttribute('data-tooltip-content')).toContain(
      i18n.t('assets.field.takeReadOnly'),
    )
  })

  // A bare glyph beside the list's box read as text, not as something to press: ← 🔍 ↗ and the
  // « ⋯ » that folds them wear the list's own box, read where the list reads it, at its gauge.
  it('wear the box of the list beside them, spread and folded, square at the control', () => {
    const { box } = renderField({ value: 'Images/Rust.png' })
    const tools = [...fieldToolsOf(box), ...foldedToolsOf(box)]

    expect(box).toHaveClass(SELECT_BOX)
    expect(tools).toHaveLength(4)
    for (const tool of tools) {
      expect(tool).toHaveClass(SELECT_BOX)
      expect(tool).toHaveClass('size-(--sc-control)')
    }
  })

  // Greyed, ← stays that box, greyed as any tool (rule 9), not a bare glyph.
  it('keeps the box of a greyed ←', () => {
    render(<Field value="Images/Rust.png" />)
    const take = fieldToolsOf(screen.getByRole('combobox', { name: 'Texture' }))[0]

    expect(take).toHaveAttribute('aria-disabled', 'true')
    expect(take).toHaveClass(SELECT_BOX, 'size-(--sc-control)')
  })
})
