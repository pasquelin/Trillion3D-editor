// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { afterEach, describe, expect, it } from 'vitest'
import { actionNamed, registerActions } from '@/core/actions/registry'
import { i18n } from '@/i18n/i18n'
import { emptyLevel } from '@/model/factory'
import { addFoliageType } from '@/model/foliageEdits'
import { openLevel, useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { fireEvent, render, screen, waitFor } from '@/testing/library-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { projectOfModules } from '@/testing/project-fixtures'
import { FOLIAGE_ACTIONS } from './actions'
import { bladesVariety, foliageType, grassType } from './foliageDefaults'
import { useFoliageDetails } from './FoliageDetails'
import { FoliagePanel } from './FoliagePanel'
import { useFoliageStore } from './foliageStore'

const MESH = 'Models/Pine/native/full/manifest.json'

/** The bar's search matches by words, as every other bar's does, over a type's name and model. */
describe('the foliage palette’s search', () => {
  it('finds a type by words apart in its name, its model’s name among them', () => {
    const level = addFoliageType(
      addFoliageType(emptyLevel('Main'), foliageType({ id: 'a', name: 'Tall tree', mesh: MESH })),
      foliageType({ id: 'b', name: 'Fern', mesh: 'Models/Moss/native/full/manifest.json' }),
    )
    openLevel('Scenes/Main.scene.json', level)
    render(<FoliagePanel />)
    const search = screen.getByRole('searchbox')

    fireEvent.change(search, { target: { value: 'tree tall' } })
    expect(screen.queryByText('Tall tree')).not.toBeNull()
    expect(screen.queryByText('Fern')).toBeNull()

    fireEvent.change(search, { target: { value: 'pine tall' } })
    expect(screen.queryByText('Tall tree')).not.toBeNull()

    fireEvent.change(search, { target: { value: 'nothing here' } })
    expect(screen.queryByText('Tall tree')).toBeNull()
    expect(
      screen.queryByText(i18n.t('foliage.searchEmpty', { query: 'nothing here' })),
    ).not.toBeNull()
  })
})

/** The grass grows on the terrains' paint: the terrain's, gone with it, kept by the scene. */
describe('the foliage panel’s grass', () => {
  afterEach(() => useProjectStore.setState({ project: null }))

  /** A scene with a grass type, in a project whose word on the terrain is `on`. */
  function grassIn(on: boolean): void {
    useProjectStore.setState({ project: projectOfModules(on ? {} : { terrain: false }) })
    const meadow = grassType({ id: 'g', name: 'Meadow' })
    const level = { ...emptyLevel('Main'), foliage: { types: [], volumes: [], grass: [meadow] } }
    openLevel('Scenes/Main.scene.json', level)
    render(<FoliagePanel />)
  }

  it('is not shown while the project switches the terrain off', () => {
    grassIn(false)

    expect(screen.queryByText('Meadow')).toBeNull()
    expect(screen.queryByText(i18n.t('foliage.grass'))).toBeNull()
  })

  it('is shown while the terrain is on', () => {
    grassIn(true)

    expect(screen.queryByText('Meadow')).not.toBeNull()
  })

  it('makes a type of blades on the red layer, no model dropped, shown in Details', async () => {
    if (!actionNamed('foliage.addGrass')) registerActions(FOLIAGE_ACTIONS)
    grassIn(true)
    useProjectStore.setState({ fs: memoryFileSystem({}) })
    fireEvent.click(screen.getByText(i18n.t('foliage.addBladesGrass')))
    await waitFor(() =>
      expect(useLevelStore.getState().level?.foliage?.grass?.[1]).toMatchObject({
        layer: 'r',
        varieties: [bladesVariety()],
      }),
    )
    expect(useFoliageStore.getState().current).toBe(
      useLevelStore.getState().level?.foliage?.grass?.[1]?.id,
    )
    useProjectStore.setState({ fs: null })
  })
})

/** Reapply's flag on the terrains' paint layers: the terrain's, as the flag's table says. */
describe('the Reapply flags, while the project switches the terrain off', () => {
  afterEach(() => {
    useProjectStore.setState({ project: null })
    useFoliageStore.setState({ tool: null, reapply: [] })
  })

  // Ticked before the switch: hidden, so no flag acts that the person cannot see nor untick.
  it('show no flag of the terrain’s, ticked though it was', () => {
    useProjectStore.setState({ project: projectOfModules({ terrain: false }) })
    useFoliageStore.setState({ tool: 'reapply', reapply: ['landscapeLayers'] })
    openLevel('Scenes/Main.scene.json', emptyLevel('Main'))
    render(<FoliagePanel />)

    expect(screen.queryByText(i18n.t('foliage.reapply_landscapeLayers'))).toBeNull()
    expect(screen.queryAllByText(i18n.t('foliage.reapply_scale'))).not.toHaveLength(0)
  })
})

/** The foliage's own part of the panel: gone with its module, the terrain's grass left alone. */
describe('the foliage panel, while the project switches the foliage off', () => {
  afterEach(() => {
    useProjectStore.setState({ project: null })
    useFoliageStore.setState({ current: null })
  })

  /** Shows whether Details has a palette row to show instead of an actor. */
  function DetailsProbe() {
    return <output aria-label="details">{String(useFoliageDetails())}</output>
  }

  /** A scene with a fir type and a meadow, the fir shown in Details, under the word `modules`. */
  function plantedIn(modules: Record<string, boolean>): void {
    useProjectStore.setState({ project: projectOfModules(modules) })
    const meadow = grassType({ id: 'g', name: 'Meadow' })
    const fir = foliageType({ id: 'fir', name: 'Fir', mesh: MESH })
    const level = addFoliageType(
      { ...emptyLevel('Main'), foliage: { types: [], volumes: [], grass: [meadow] } },
      fir,
    )
    openLevel('Scenes/Main.scene.json', level)
    useFoliageStore.setState({ current: 'fir' })
    render(
      <>
        <FoliagePanel />
        <DetailsProbe />
      </>,
    )
  }

  it('shows the Grass section alone, no type, no tool, no search, nothing for Details', () => {
    plantedIn({ foliage: false })

    expect(screen.queryByText('Meadow')).not.toBeNull()
    expect(screen.queryByText('Fir')).toBeNull()
    expect(screen.queryByText(i18n.t('foliage.palette'))).toBeNull()
    expect(screen.queryByText(i18n.t('foliage.volumes'))).toBeNull()
    expect(screen.queryByRole('searchbox')).toBeNull()
    expect(screen.getByRole('status', { name: 'details' }).textContent).toBe('false')
  })

  it('shows the palette and the type in Details while it is on', () => {
    plantedIn({})

    expect(screen.queryByText('Fir')).not.toBeNull()
    expect(screen.getByRole('status', { name: 'details' }).textContent).toBe('true')
  })
})
