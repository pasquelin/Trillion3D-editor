// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import type { DockviewApi, DockviewGroupPanel, IWatermarkPanelProps } from 'dockview-react'
import { act, fireEvent, render, screen, within } from '@/testing/library-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { fileInk } from '@/features/content/kindStyle'
import { LibraryPanel, LibraryPanelActions } from '@/features/library/LibraryPanel'
import { LibraryWindow } from '@/features/library/LibraryWindow'
import { emptyLevel } from '@/model/factory'
import type { Project } from '@/model/project'
import { closeLevel, openLevel } from '@/stores/level'
import { storedRecentDocuments } from '@/project/recentDocuments'
import { projectFs, useProjectStore } from '@/stores/project'
import { noteRecentDocument } from '../recentDocuments'
import { DocumentsIdle } from './DocumentsIdle'
// Loaded up front: the centre imports it lazily, and the first import of the library is slow.
import './DocumentsLibrary'

const mocks = vi.hoisted(() => ({ runAction: vi.fn() }))

vi.mock('../commands', () => ({ COMMANDS: { openProject: vi.fn(), newProject: vi.fn() } }))
// Every tile is made through the creating action of its kind: the call is what is checked here.
vi.mock('@/core/actions/registry', async importOriginal => ({
  ...(await importOriginal<typeof import('@/core/actions/registry')>()),
  runAction: mocks.runAction,
}))

/** What Dockview hands a watermark. `group` is set only on the per-group mount. */
const watermark = (group?: DockviewGroupPanel): IWatermarkPanelProps => ({
  // Never read: the component branches on `group` alone, and a real api needs a live Dockview.
  containerApi: {} as DockviewApi,
  group,
})

/** A project as the store holds one; only its presence is read here. */
const PROJECT: Project = {
  format: 't3d-project',
  version: 1,
  id: 'p_test',
  name: 'Lot 7',
  description: '',
  startLevel: 'Scenes/Main.scene.json',
  created: 0,
  template: 'empty',
}

const START_TITLE = 'Pour commencer, choisissez un modèle'
const LOADING = 'Chargement…'
const BASIC_HINT = 'Un sol, un soleil et une caméra — de quoi juger un modèle tout de suite'
const EMPTY_HINT = 'Une scène nouvelle : le ciel et le soleil du moteur, rien d’autre'

/** A starting point's tile, by its kind and id. */
function tile(scope: ParentNode, id: string): HTMLElement {
  const found = scope.querySelector<HTMLElement>(`[data-sc="field:document.template.${id}"]`)
  if (!found) throw new Error(`no tile ${id}`)
  return found
}

/** The row of the column in front: the kind, or the family, the tiles are of. */
const railInFront = (scope: ParentNode): string =>
  scope.querySelector('[aria-current="page"]')?.textContent ?? ''

/** The centre of an open project holding `files`, once its library has arrived. */
async function idleCentre(files: Record<string, string> = {}): Promise<HTMLElement> {
  useProjectStore.setState({ project: PROJECT, fs: memoryFileSystem(files) })
  const { container } = render(<DocumentsIdle {...watermark()} />)
  await screen.findByText(START_TITLE)
  return container
}

beforeAll(() => {
  // jsdom lays nothing out: the grid scrolls its picked tile into sight as it opens.
  Element.prototype.scrollIntoView = () => undefined
})

beforeEach(() => {
  localStorage.clear()
  useProjectStore.setState({ project: null, fs: null, known: true, opening: false })
  closeLevel()
  mocks.runAction.mockReset()
  mocks.runAction.mockResolvedValue({ ok: true, data: { path: 'Scenes/Base.scene.json' } })
})

describe('the empty centre', () => {
  it('leaves the centre to the start page when there is no project, drawing nothing under it', () => {
    const { container } = render(<DocumentsIdle {...watermark()} />)

    // The start page over the centre offers the two ways to one (`EditorStartScreen`).
    expect(container.childElementCount).toBe(0)
  })

  it('opens the library on the scenes inside a project, the default one picked', async () => {
    const centre = await idleCentre()

    expect(railInFront(centre)).toMatch(/^Scène/)
    expect(tile(centre, 'level.basic')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText(BASIC_HINT)).toBeInTheDocument()
  })

  it('shows what a tile does once it is picked', async () => {
    const centre = await idleCentre()

    fireEvent.click(tile(centre, 'level.empty'))

    expect(tile(centre, 'level.empty')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText(EMPTY_HINT)).toBeInTheDocument()
    expect(screen.queryByText(BASIC_HINT)).not.toBeInTheDocument()
  })

  it('makes the picked scene and opens it from « Créer »', async () => {
    await idleCentre()

    fireEvent.click(screen.getByRole('button', { name: 'Créer' }))

    expect(mocks.runAction).toHaveBeenCalledWith('level.create', { template: 'basic', open: true })
  })

  it('makes a scene and opens it on a double-click', async () => {
    const centre = await idleCentre()

    fireEvent.dblClick(tile(centre, 'level.empty'))

    expect(mocks.runAction).toHaveBeenCalledWith('level.create', { template: 'empty', open: true })
  })

  it('leaves the panel in the band where it was', async () => {
    const band = render(<LibraryPanel />).container
    const centre = await idleCentre()

    fireEvent.click(tile(centre, 'level.empty'))
    const search = centre.querySelector('input[type="search"]')
    if (!search) throw new Error('no search')
    fireEvent.change(search, { target: { value: 'zzzz' } })
    await within(centre).findByText('Aucun résultat pour ce filtre.')

    expect(railInFront(band)).toMatch(/^Système de particules/)
    expect(
      within(band).getByText('Choisissez une tuile pour voir ce qu’elle fait'),
    ).toBeInTheDocument()
    expect(tile(band, 'particleSystem.fire')).toHaveAttribute('aria-pressed', 'false')
  })

  // Dockview mounts the factory per EMPTY GROUP as well: a split left empty is not a missing project.
  it('stays a plain message when it fills a group rather than the centre', () => {
    useProjectStore.setState({ project: PROJECT })
    // Only the presence of a group is read: a real one needs a live Dockview.
    render(<DocumentsIdle {...watermark({} as DockviewGroupPanel)} />)

    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    expect(screen.getByText(/Aucun document ouvert/)).toBeInTheDocument()
  })
})

describe('the documents opened last, a family of the library', () => {
  const RECENT = 'Documents récents'
  const BRICK = 'Materials/Brick.mtlx'
  const HUD = 'GUI/Hud.ui.json'
  const RECENT_TILE = 'field:document.template.recent.'

  /** The recent tiles, in the order the grid draws them, by the path each opens. */
  const recentTiles = (scope: ParentNode): string[] =>
    [...scope.querySelectorAll<HTMLElement>(`[data-sc^="${RECENT_TILE}"]`)].map(one =>
      (one.dataset.sc ?? '').replace(RECENT_TILE, ''),
    )

  /** The recent tile that opens `path`, once the grid has drawn it. */
  const recentTile = (scope: ParentNode, path: string): Promise<HTMLElement> =>
    vi.waitFor(() => {
      const found = scope.querySelector<HTMLElement>(`[data-sc="${RECENT_TILE}${path}"]`)
      if (!found) throw new Error(`no recent tile ${path}`)
      return found
    })

  /** The rows of the column on the left, top to bottom: every row that is not a tile. */
  const railRows = (scope: ParentNode): HTMLElement[] => [
    ...scope.querySelectorAll<HTMLElement>(
      'li > button:not([data-sc^="field:document.template."])',
    ),
  ]

  /** The row of the column whose label starts with `label`. */
  const railRow = (scope: ParentNode, label: string): HTMLElement | undefined =>
    railRows(scope).find(one => one.textContent?.startsWith(label))

  /** The column on the right of the library: what is picked. */
  const rightColumn = (scope: ParentNode): HTMLElement => {
    const found = scope.querySelector<HTMLElement>('aside')
    if (!found) throw new Error('no right column')
    return found
  }

  /** The recent family's row of the column, once the list has been read. */
  const recentRailRow = (scope: ParentNode): Promise<HTMLElement> =>
    vi.waitFor(() => {
      const found = railRow(scope, RECENT)
      if (!found) throw new Error('no recent family')
      return found
    })

  /** The centre, its recent family picked once the list has been read. */
  async function onRecent(files: Record<string, string>): Promise<HTMLElement> {
    const centre = await idleCentre(files)
    fireEvent.click(await recentRailRow(centre))
    return centre
  }

  it('is no family at all in a project that opened none yet', async () => {
    // The reads wait out a burst of changes on a timer: a clock of the test's own runs every one
    // armed, whenever the centre leaves it.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true })
    let centre: HTMLElement
    try {
      centre = await idleCentre()
      // The list has been read, and was empty: a family that came with the answer would be here.
      await act(() => vi.runOnlyPendingTimersAsync())
    } finally {
      vi.useRealTimers()
    }

    expect(screen.queryByText(RECENT)).not.toBeInTheDocument()
    expect(railRows(centre)[0]?.textContent).toMatch(/^Scène/)
    expect(recentTiles(centre)).toEqual([])
  })

  it('heads the column, above the scenes, saying how many it holds', async () => {
    noteRecentDocument(PROJECT.id, { kind: 'material', path: BRICK })
    noteRecentDocument(PROJECT.id, { kind: 'gui', path: HUD })
    const centre = await idleCentre({ [BRICK]: '', [HUD]: '' })

    await vi.waitFor(() => expect(railRows(centre)[0]?.textContent).toBe(`${RECENT}2`))
    expect(railRows(centre)[1]?.textContent).toMatch(/^Scène/)
    // A row of the column like the kinds' own, in the same list, its glyph before the name.
    const recent = railRows(centre)[0]
    const gui = railRow(centre, 'Interface')
    expect(recent?.className).toBe(gui?.className)
    expect(recent?.querySelector('svg')).not.toBeNull()
    expect(recent?.closest('ul')).toBe(gui?.closest('ul'))
  })

  it('leaves the scenes in front as the centre opens', async () => {
    noteRecentDocument(PROJECT.id, { kind: 'material', path: BRICK })
    const centre = await idleCentre({ [BRICK]: '' })
    await recentRailRow(centre)

    expect(railInFront(centre)).toMatch(/^Scène/)
    expect(tile(centre, 'level.basic')).toHaveAttribute('aria-pressed', 'true')
    expect(recentTiles(centre)).toEqual([])
  })

  it('shows them as tiles, most recent first, drawn as the templates are', async () => {
    noteRecentDocument(PROJECT.id, { kind: 'material', path: BRICK })
    noteRecentDocument(PROJECT.id, { kind: 'gui', path: HUD })
    const centre = await idleCentre({ [BRICK]: '', [HUD]: '' })
    const template = tile(centre, 'level.empty').className
    fireEvent.click(await recentRailRow(centre))

    expect(railInFront(centre)).toBe(`${RECENT}2`)
    expect(recentTiles(centre)).toEqual([HUD, BRICK])
    const brick = await recentTile(centre, BRICK)
    expect(brick.className).toBe(template)
    expect(within(brick).getByText('Brick.mtlx')).toBeInTheDocument()
    // The Content Browser's glyph and hue for the kind of its file.
    const ink = fileInk('material')
    if (!ink) throw new Error('a material has a hue')
    expect(brick.querySelector('svg')?.getAttribute('class')).toContain(ink)
    // Under a section head like every family's.
    expect(centre.querySelector('[data-sc="section:library.recent"]')).not.toBeNull()
  })

  it('says on each tile the kind of its document, and where it lies', async () => {
    noteRecentDocument(PROJECT.id, { kind: 'material', path: BRICK })
    const centre = await onRecent({ [BRICK]: '' })

    expect(await recentTile(centre, BRICK)).toHaveAttribute(
      'data-tooltip-content',
      'Matière dans Materials',
    )
  })

  it('says in the right column what the tile says, and what a double-click does under it', async () => {
    noteRecentDocument(PROJECT.id, { kind: 'material', path: BRICK })
    const centre = await onRecent({ [BRICK]: '' })

    fireEvent.click(await recentTile(centre, BRICK))

    const column = rightColumn(centre)
    expect(within(column).getByText('Matière dans Materials')).toBeInTheDocument()
    expect(within(column).getByText('Un double-clic rouvre ce document')).toBeInTheDocument()
    expect(within(column).getByRole('button', { name: 'Ouvrir' })).toHaveAttribute(
      'data-tooltip-content',
      'Rouvre ce document dans la vue où il a été ouvert la dernière fois, comme un double-clic sur sa tuile',
    )
  })

  it('says on its row how many it shows', async () => {
    noteRecentDocument(PROJECT.id, { kind: 'material', path: BRICK })
    noteRecentDocument(PROJECT.id, { kind: 'gui', path: HUD })
    const centre = await idleCentre({ [BRICK]: '', [HUD]: '' })

    await vi.waitFor(() =>
      expect(railRow(centre, RECENT)).toHaveAttribute(
        'data-tooltip-content',
        'Montre les 2 derniers documents ouverts dans ce projet, le plus récent en premier',
      ),
    )
  })

  it('says it in the singular when it shows one', async () => {
    noteRecentDocument(PROJECT.id, { kind: 'material', path: BRICK })
    const centre = await idleCentre({ [BRICK]: '' })

    await vi.waitFor(() =>
      expect(railRow(centre, RECENT)).toHaveAttribute(
        'data-tooltip-content',
        'Montre le dernier document ouvert dans ce projet',
      ),
    )
  })

  it('picks a tile on a click, and opens it from « Ouvrir »', async () => {
    noteRecentDocument(PROJECT.id, { kind: 'gui', path: HUD })
    const centre = await onRecent({ [HUD]: '' })
    const hud = await recentTile(centre, HUD)

    fireEvent.click(hud)

    expect(hud).toHaveAttribute('aria-pressed', 'true')
    expect(mocks.runAction).not.toHaveBeenCalled()
    const column = rightColumn(centre)
    expect(within(column).getByText('Hud')).toBeInTheDocument()
    expect(within(column).queryByRole('button', { name: 'Créer' })).not.toBeInTheDocument()

    fireEvent.click(within(column).getByRole('button', { name: 'Ouvrir' }))

    expect(mocks.runAction).toHaveBeenCalledWith('files.open', { path: HUD })
  })

  it('opens a document as the Content Browser does, on a double-click of its tile', async () => {
    noteRecentDocument(PROJECT.id, { kind: 'gui', path: HUD })
    const centre = await onRecent({ [HUD]: '' })

    fireEvent.dblClick(await recentTile(centre, HUD))

    expect(mocks.runAction).toHaveBeenCalledWith('files.open', { path: HUD })
  })

  it('opens a file again in the view it was last opened in', async () => {
    const MAP = 'Input/Player.input.json'
    noteRecentDocument(PROJECT.id, { kind: 'code', path: MAP })
    const centre = await onRecent({ [MAP]: '' })

    fireEvent.dblClick(await recentTile(centre, MAP))

    expect(mocks.runAction).toHaveBeenCalledWith('code.open', { path: MAP })
    expect(mocks.runAction).not.toHaveBeenCalledWith('files.open', expect.anything())
  })

  it('says an image a model carries lies in the model’s folder', async () => {
    const IMAGE = 'Models/Car.glb#images/2.png'
    noteRecentDocument(PROJECT.id, { kind: 'image', path: IMAGE })
    const centre = await onRecent({ 'Models/Car.glb': '' })

    expect(await recentTile(centre, IMAGE)).toHaveAttribute(
      'data-tooltip-content',
      'Image dans Models',
    )
  })

  it('folds and unfolds with every section of the library, from the title row', async () => {
    noteRecentDocument(PROJECT.id, { kind: 'material', path: BRICK })
    const centre = await onRecent({ [BRICK]: '' })
    await recentTile(centre, BRICK)

    fireEvent.click(screen.getByRole('button', { name: 'Tout replier' }))
    expect(recentTiles(centre)).toEqual([])

    fireEvent.click(screen.getByRole('button', { name: 'Tout déplier' }))
    expect(recentTiles(centre)).toEqual([BRICK])
  })

  it('is looked through by the search, as every family is', async () => {
    noteRecentDocument(PROJECT.id, { kind: 'material', path: BRICK })
    const centre = await idleCentre({ [BRICK]: '' })
    await recentRailRow(centre)
    const search = centre.querySelector('input[type="search"]')
    if (!search) throw new Error('no search')

    fireEvent.change(search, { target: { value: 'brick' } })

    expect(await recentTile(centre, BRICK)).toBeInTheDocument()
  })

  it('is searched by the name, the kind and the folder of a document, not by its sentences', async () => {
    noteRecentDocument(PROJECT.id, { kind: 'material', path: BRICK })
    const centre = await idleCentre({ [BRICK]: '' })
    await recentRailRow(centre)
    const search = centre.querySelector('input[type="search"]')
    if (!search) throw new Error('no search')

    for (const found of ['brick', 'matière', 'materials']) {
      fireEvent.change(search, { target: { value: found } })
      await vi.waitFor(() => expect(recentTiles(centre)).toEqual([BRICK]))
      // Each word left out of what is searched: the tile found a moment ago goes.
      for (const said of ['document', 'clic', 'rouvre', 'récents']) {
        fireEvent.change(search, { target: { value: said } })
        await vi.waitFor(() => expect(recentTiles(centre)).toEqual([]))
        fireEvent.change(search, { target: { value: found } })
        await vi.waitFor(() => expect(recentTiles(centre)).toEqual([BRICK]))
      }
    }
  })

  it('says its search looks through the recent documents only where they are', async () => {
    noteRecentDocument(PROJECT.id, { kind: 'material', path: BRICK })
    const band = render(<LibraryPanelActions />).container
    const centre = await idleCentre({ [BRICK]: '' })
    await recentRailRow(centre)
    const withRecent =
      'ainsi que les documents récents dont le nom, le type ou le dossier les contient'

    expect(centre.innerHTML.includes(withRecent)).toBe(true)
    expect(band.innerHTML).toContain(
      'Ne garde que les modèles dont le nom, la description, la famille ou le type contient chacun des mots tapés.',
    )
    expect(band.innerHTML.includes(withRecent)).toBe(false)
  })

  it('follows the documents another tab of the project opens', async () => {
    noteRecentDocument(PROJECT.id, { kind: 'material', path: BRICK })
    const centre = await onRecent({ [BRICK]: '', [HUD]: '' })
    await recentTile(centre, BRICK)

    // Written by the other tab: this one hears it from the browser alone.
    const key = `trillion3d.recentDocuments.${PROJECT.id}`
    const written = [
      { kind: 'gui', path: HUD },
      { kind: 'material', path: BRICK },
    ]
    localStorage.setItem(key, JSON.stringify(written))
    act(() => void window.dispatchEvent(new StorageEvent('storage', { key })))

    await vi.waitFor(() => expect(recentTiles(centre)).toEqual([HUD, BRICK]))
  })

  it('takes away the tile of a document a double-click finds gone', async () => {
    noteRecentDocument(PROJECT.id, { kind: 'material', path: BRICK })
    noteRecentDocument(PROJECT.id, { kind: 'gui', path: HUD })
    const centre = await onRecent({ [BRICK]: '', [HUD]: '' })
    const brick = await recentTile(centre, BRICK)

    await projectFs().remove(BRICK)
    mocks.runAction.mockResolvedValue({ ok: false, error: `Nothing at ${BRICK}` })
    fireEvent.dblClick(brick)

    await vi.waitFor(() => expect(recentTiles(centre)).toEqual([HUD]))
  })

  const CAR = 'Models/Car.glb'
  /** A model as a `.gltf`'s text, carrying two images. */
  const TWO_IMAGES = '{"asset":{"version":"2.0"},"images":[{},{}]}'

  it('takes the tile away for good when a double-click finds its image gone from its model', async () => {
    const IMAGE = 'Models/Car.glb#images/2.png'
    noteRecentDocument(PROJECT.id, { kind: 'image', path: IMAGE })
    noteRecentDocument(PROJECT.id, { kind: 'material', path: BRICK })
    // Exported again with two images: the third is no longer in it.
    const centre = await onRecent({ [CAR]: TWO_IMAGES, [BRICK]: '' })
    const image = await recentTile(centre, IMAGE)

    mocks.runAction.mockResolvedValue({ ok: false, error: 'the file has no image 2' })
    fireEvent.dblClick(image)

    await vi.waitFor(() => expect(recentTiles(centre)).toEqual([BRICK]))
    expect(storedRecentDocuments(PROJECT.id).map(one => one.path)).toEqual([BRICK])
  })

  it('keeps the tile of a document a refused double-click finds still there', async () => {
    const IMAGE = 'Models/Car.glb#images/1.png'
    noteRecentDocument(PROJECT.id, { kind: 'image', path: IMAGE })
    noteRecentDocument(PROJECT.id, { kind: 'material', path: BRICK })
    const centre = await onRecent({ [CAR]: TWO_IMAGES, [BRICK]: '' })
    const image = await recentTile(centre, IMAGE)

    mocks.runAction.mockResolvedValue({ ok: false, error: 'too large' })
    fireEvent.dblClick(image)
    fireEvent.dblClick(await recentTile(centre, BRICK))

    await vi.waitFor(() => expect(mocks.runAction).toHaveBeenCalledTimes(2))
    await act(() => new Promise(resolve => setTimeout(resolve, 0)))
    expect(recentTiles(centre)).toEqual([BRICK, IMAGE])
    expect(storedRecentDocuments(PROJECT.id).map(one => one.path)).toEqual([BRICK, IMAGE])
  })

  it('leaves out a document deleted since, and the whole family when none is left', async () => {
    noteRecentDocument(PROJECT.id, { kind: 'material', path: BRICK })
    noteRecentDocument(PROJECT.id, { kind: 'gui', path: HUD })
    const centre = await onRecent({ [HUD]: '' })

    // The list has been read: the document that stands is drawn, the one deleted is not.
    await recentTile(centre, HUD)
    expect(recentTiles(centre)).toEqual([HUD])

    await projectFs().remove(HUD)
    act(() => void window.dispatchEvent(new Event('focus')))

    await vi.waitFor(() => expect(railRow(centre, RECENT)).toBeUndefined())
    expect(recentTiles(centre)).toEqual([])
    // The centre stands on the scenes again rather than on a family gone.
    expect(railInFront(centre)).toMatch(/^Scène/)
  })

  it('stays on the scenes when the family comes back after it went', async () => {
    noteRecentDocument(PROJECT.id, { kind: 'gui', path: HUD })
    const centre = await onRecent({ [HUD]: '' })
    fireEvent.click(await recentTile(centre, HUD))

    await projectFs().remove(HUD)
    act(() => void window.dispatchEvent(new Event('focus')))
    await vi.waitFor(() => expect(railRow(centre, RECENT)).toBeUndefined())

    // Back, as another tab of the project made it again.
    await projectFs().write(HUD, '')
    act(() => void window.dispatchEvent(new Event('focus')))
    await recentRailRow(centre)

    expect(railInFront(centre)).toMatch(/^Scène/)
    expect(recentTiles(centre)).toEqual([])
    expect(within(rightColumn(centre)).queryByRole('button', { name: 'Ouvrir' })).toBeNull()
  })

  it('lets go of a tile picked whose document leaves the family alone', async () => {
    noteRecentDocument(PROJECT.id, { kind: 'material', path: BRICK })
    noteRecentDocument(PROJECT.id, { kind: 'gui', path: HUD })
    const centre = await onRecent({ [BRICK]: '', [HUD]: '' })
    fireEvent.click(await recentTile(centre, HUD))

    await projectFs().remove(HUD)
    act(() => void window.dispatchEvent(new Event('focus')))
    await vi.waitFor(() => expect(recentTiles(centre)).toEqual([BRICK]))

    // Back, as another tab of the project made it again: not picked any more.
    await projectFs().write(HUD, '')
    act(() => void window.dispatchEvent(new Event('focus')))
    const hud = await recentTile(centre, HUD)

    expect(hud).toHaveAttribute('aria-pressed', 'false')
    expect(within(rightColumn(centre)).queryByText('Hud')).toBeNull()
    expect(within(rightColumn(centre)).queryByRole('button', { name: 'Ouvrir' })).toBeNull()
  })

  it('is not offered where a document is made, nor in the band’s library', async () => {
    noteRecentDocument(PROJECT.id, { kind: 'material', path: BRICK })
    useProjectStore.setState({ project: PROJECT, fs: memoryFileSystem({ [BRICK]: '' }) })
    render(<LibraryWindow kind="level" value="basic" onClose={() => undefined} />)
    render(<LibraryPanel />)
    // The centre, beside them, offers it: by then the list has been read for all three.
    const centre = await idleCentre({ [BRICK]: '' })
    await recentRailRow(centre)

    const everywhere = railRows(document.body).filter(one => one.textContent?.startsWith(RECENT))
    expect(everywhere).toEqual([railRow(centre, RECENT)])
  })
})

// The library is for a project with nothing open: shown while one opens, it flashes for the blink
// its scene, or its remembered tabs, take to arrive.
describe('the centre while a project opens', () => {
  it('stays quiet until the start scene is read, then offers the library if none came', async () => {
    useProjectStore.setState({ project: PROJECT, fs: memoryFileSystem(), opening: true })
    render(<DocumentsIdle {...watermark()} />)

    expect(screen.getByText(LOADING)).toBeInTheDocument()
    expect(screen.queryByText(START_TITLE)).not.toBeInTheDocument()

    act(() => useProjectStore.setState({ opening: false }))
    expect(await screen.findByText(START_TITLE)).toBeInTheDocument()
  })

  it('stays quiet while the last project is still being reopened', () => {
    useProjectStore.setState({ project: PROJECT, fs: memoryFileSystem(), known: false })
    render(<DocumentsIdle {...watermark()} />)

    expect(screen.getByText(LOADING)).toBeInTheDocument()
    expect(screen.queryByText(START_TITLE)).not.toBeInTheDocument()
  })

  it('never offers the library while a scene is open, its tab on its way', async () => {
    useProjectStore.setState({ project: PROJECT, fs: memoryFileSystem() })
    act(() => openLevel('Scenes/Main.scene.json', emptyLevel('Main')))
    render(<DocumentsIdle {...watermark()} />)

    expect(screen.queryByText(START_TITLE)).not.toBeInTheDocument()

    act(() => closeLevel())
    expect(await screen.findByText(START_TITLE)).toBeInTheDocument()
  })
})

describe('the library of a project that switched the particles off', () => {
  /** The row of the band's column whose label starts with `label`. */
  const row = (band: ParentNode, label: string) =>
    [...band.querySelectorAll<HTMLElement>('li > button')].find(one =>
      one.textContent?.startsWith(label),
    )

  // The band put back on the particles' kind, whole, as the suites before and after find it.
  afterEach(() => {
    act(() => useProjectStore.setState({ project: PROJECT }))
    const particles = row(render(<LibraryPanel />).container, 'Système de particules')
    if (particles) fireEvent.click(particles)
  })

  // Its effects would make files nothing plays: the band stands on the next kind, then comes back.
  it('offers no particle effect, every one back with the particles', () => {
    useProjectStore.setState({ project: { ...PROJECT, modules: { particles: false } } })
    const band = render(<LibraryPanel />).container

    expect(railInFront(band)).not.toMatch(/^Système de particules/)
    expect(band.querySelector('[data-sc="field:document.template.particleSystem.fire"]')).toBeNull()

    act(() => useProjectStore.setState({ project: PROJECT }))
    expect(railInFront(band)).toMatch(/^Système de particules/)
  })

  // A family of the hidden kind is none of the next: the grid stood empty, no row of it lit.
  it('stands on every family of the next kind, from a family of the particles', () => {
    useProjectStore.setState({ project: PROJECT })
    const band = render(<LibraryPanel />).container
    const explosions = row(band, 'Explosions')
    if (!explosions) throw new Error('no family Explosions')
    fireEvent.click(explosions)
    expect(railInFront(band)).toMatch(/^Explosions/)

    act(() => useProjectStore.setState({ project: { ...PROJECT, modules: { particles: false } } }))

    expect(railInFront(band)).not.toBe('')
    expect(band.querySelector('[data-sc^="field:document.template."]')).not.toBeNull()
  })
})
