// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { describe, expect, it } from 'vitest'
import { i18n } from '@/i18n/i18n'
import { emptyLevel } from '@/model/factory'
import { addFoliageType } from '@/model/foliageEdits'
import { openLevel } from '@/stores/level'
import { fireEvent, render, screen } from '@/testing/library-fixtures'
import { foliageType } from './foliageDefaults'
import { FoliagePanel } from './FoliagePanel'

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
