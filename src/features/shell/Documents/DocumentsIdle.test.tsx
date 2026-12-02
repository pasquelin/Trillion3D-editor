// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import type { DockviewApi, DockviewGroupPanel, IWatermarkPanelProps } from 'dockview-react'
import { act, fireEvent, render, screen, within } from '@/testing/library-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { LibraryPanel } from '@/features/library/LibraryPanel'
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
  it('offers the two ways to a project when there is none', () => {
    render(<DocumentsIdle {...watermark()} />)

    expect(screen.getByRole('button', { name: 'Ouvrir un projet' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Créer un projet' })).toBeInTheDocument()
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

describe('the documents opened last, above the library', () => {
  const RECENT = 'Documents récents'
  const BRICK = 'Materials/Brick.mtlx'
  const HUD = 'GUI/Hud.ui.json'

  /** The recent tiles, in the order the row draws them, by the path each opens. */
  const recentTiles = (scope: ParentNode): string[] =>
    [...scope.querySelectorAll<HTMLElement>('[data-sc^="field:documents.recent."]')].map(one =>
      (one.dataset.sc ?? '').replace('field:documents.recent.', ''),
    )

  it('shows nothing, not even its title, in a project that opened none yet', async () => {
    const centre = await idleCentre()

    expect(screen.queryByText(RECENT)).not.toBeInTheDocument()
    expect(recentTiles(centre)).toEqual([])
  })

  it('lists them most recent first under a title of its own', async () => {
    noteRecentDocument(PROJECT.id, { kind: 'material', path: BRICK })
    noteRecentDocument(PROJECT.id, { kind: 'gui', path: HUD })
    const centre = await idleCentre({ [BRICK]: '', [HUD]: '' })

    expect(await screen.findByText(RECENT)).toBeInTheDocument()
    expect(recentTiles(centre)).toEqual([HUD, BRICK])
  })

  it('says on each tile the kind of its document, and where it lies', async () => {
    noteRecentDocument(PROJECT.id, { kind: 'material', path: BRICK })
    await idleCentre({ [BRICK]: '' })

    const tile = await screen.findByRole('button', { name: /Brick/ })
    expect(within(tile).getByText('Brick.mtlx')).toBeInTheDocument()
    expect(tile.querySelector('[data-tooltip-content]')).toHaveAttribute(
      'data-tooltip-content',
      'Matière dans Materials. Un clic rouvre ce document.',
    )
  })

  it('opens a document as the Content Browser does, on a click', async () => {
    noteRecentDocument(PROJECT.id, { kind: 'gui', path: HUD })
    await idleCentre({ [HUD]: '' })

    fireEvent.click(await screen.findByRole('button', { name: /Hud/ }))

    expect(mocks.runAction).toHaveBeenCalledWith('files.open', { path: HUD })
  })

  it('opens a file again in the view it was last opened in', async () => {
    const MAP = 'Input/Player.input.json'
    noteRecentDocument(PROJECT.id, { kind: 'code', path: MAP })
    await idleCentre({ [MAP]: '' })

    fireEvent.click(await screen.findByRole('button', { name: /Player/ }))

    expect(mocks.runAction).toHaveBeenCalledWith('code.open', { path: MAP })
    expect(mocks.runAction).not.toHaveBeenCalledWith('files.open', expect.anything())
  })

  it('says an image a model carries lies in the model’s folder', async () => {
    const IMAGE = 'Models/Car.glb#images/2.png'
    noteRecentDocument(PROJECT.id, { kind: 'image', path: IMAGE })
    const centre = await idleCentre({ 'Models/Car.glb': '' })

    await vi.waitFor(() => expect(recentTiles(centre)).toEqual([IMAGE]))
    const tile = centre.querySelector(`[data-sc="field:documents.recent.${IMAGE}"]`)
    expect(tile?.querySelector('[data-tooltip-content]')).toHaveAttribute(
      'data-tooltip-content',
      'Image dans Models. Un clic rouvre ce document.',
    )
  })

  it('follows the documents another tab of the project opens', async () => {
    noteRecentDocument(PROJECT.id, { kind: 'material', path: BRICK })
    const centre = await idleCentre({ [BRICK]: '', [HUD]: '' })
    await screen.findByText(RECENT)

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

  it('takes away, back on the page, a document deleted outside the editor', async () => {
    noteRecentDocument(PROJECT.id, { kind: 'material', path: BRICK })
    const centre = await idleCentre({ [BRICK]: '' })
    await screen.findByText(RECENT)

    // A folder on disk tells the editor nothing of its changes.
    await projectFs().remove(BRICK)
    act(() => void window.dispatchEvent(new Event('focus')))

    await vi.waitFor(() => expect(recentTiles(centre)).toEqual([]))
  })

  it('takes away the tile of a document a click finds gone', async () => {
    noteRecentDocument(PROJECT.id, { kind: 'material', path: BRICK })
    const centre = await idleCentre({ [BRICK]: '' })
    const tile = await screen.findByRole('button', { name: /Brick/ })

    await projectFs().remove(BRICK)
    mocks.runAction.mockResolvedValue({ ok: false, error: `Nothing at ${BRICK}` })
    fireEvent.click(tile)

    await vi.waitFor(() => expect(recentTiles(centre)).toEqual([]))
  })

  const CAR = 'Models/Car.glb'
  /** A model as a `.gltf`'s text, carrying two images. */
  const TWO_IMAGES = '{"asset":{"version":"2.0"},"images":[{},{}]}'

  /** The recent tile that opens `path`, once the row has drawn it. */
  const recentTile = (scope: ParentNode, path: string): Promise<HTMLElement> =>
    vi.waitFor(() => {
      const found = scope.querySelector<HTMLElement>(`[data-sc="field:documents.recent.${path}"]`)
      if (!found) throw new Error(`no recent tile ${path}`)
      return found
    })

  it('takes the tile away for good when a click finds its image gone from its model', async () => {
    const IMAGE = 'Models/Car.glb#images/2.png'
    noteRecentDocument(PROJECT.id, { kind: 'image', path: IMAGE })
    // Exported again with two images: the third is no longer in it.
    const centre = await idleCentre({ [CAR]: TWO_IMAGES })
    const tile = await recentTile(centre, IMAGE)

    mocks.runAction.mockResolvedValue({ ok: false, error: 'the file has no image 2' })
    fireEvent.click(tile)

    await vi.waitFor(() => expect(recentTiles(centre)).toEqual([]))
    expect(storedRecentDocuments(PROJECT.id)).toEqual([])
  })

  it('keeps the tile of a document a refused click finds still there', async () => {
    const IMAGE = 'Models/Car.glb#images/1.png'
    noteRecentDocument(PROJECT.id, { kind: 'image', path: IMAGE })
    noteRecentDocument(PROJECT.id, { kind: 'material', path: BRICK })
    const centre = await idleCentre({ [CAR]: TWO_IMAGES, [BRICK]: '' })
    const tile = await recentTile(centre, IMAGE)

    mocks.runAction.mockResolvedValue({ ok: false, error: 'too large' })
    fireEvent.click(tile)
    fireEvent.click(screen.getByRole('button', { name: /Brick/ }))

    await vi.waitFor(() => expect(mocks.runAction).toHaveBeenCalledTimes(2))
    await act(() => new Promise(resolve => setTimeout(resolve, 0)))
    expect(recentTiles(centre)).toEqual([BRICK, IMAGE])
    expect(storedRecentDocuments(PROJECT.id).map(one => one.path)).toEqual([BRICK, IMAGE])
  })

  it('leaves out a document deleted since, and the whole block when none is left', async () => {
    noteRecentDocument(PROJECT.id, { kind: 'material', path: BRICK })
    noteRecentDocument(PROJECT.id, { kind: 'gui', path: HUD })
    const centre = await idleCentre({ [HUD]: '' })

    // The row has read the list: the document that stands is drawn, the one deleted is not.
    await screen.findByRole('button', { name: /Hud/ })
    expect(recentTiles(centre)).toEqual([HUD])

    await projectFs().remove(HUD)
    act(() => void window.dispatchEvent(new Event('focus')))

    await vi.waitFor(() => expect(screen.queryByText(RECENT)).not.toBeInTheDocument())
    expect(recentTiles(centre)).toEqual([])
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
