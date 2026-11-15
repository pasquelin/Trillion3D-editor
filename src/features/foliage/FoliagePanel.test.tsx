// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { afterEach, describe, expect, it } from 'vitest'
import { i18n } from '@/i18n/i18n'
import { emptyLevel } from '@/model/factory'
import { addFoliageType } from '@/model/foliageEdits'
import { openLevel } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { fireEvent, render, screen } from '@/testing/library-fixtures'
import { projectOfModules } from '@/testing/project-fixtures'
import { foliageType, grassType } from './foliageDefaults'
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
