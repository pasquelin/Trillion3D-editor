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
import { useProjectStore } from '@/stores/project'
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

/** The centre of an open project, once its library has arrived. */
async function idleCentre(): Promise<HTMLElement> {
  useProjectStore.setState({ project: PROJECT, fs: memoryFileSystem() })
  const { container } = render(<DocumentsIdle {...watermark()} />)
  await screen.findByText(START_TITLE)
  return container
}

beforeAll(() => {
  // jsdom lays nothing out: the grid scrolls its picked tile into sight as it opens.
  Element.prototype.scrollIntoView = () => undefined
})

beforeEach(() => {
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
