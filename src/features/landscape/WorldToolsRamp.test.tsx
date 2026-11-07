// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { beforeEach, describe, expect, it } from 'vitest'
import { i18n } from '@/i18n/i18n'
import { reliefLayer, terrainEditLayer } from '@/shared/domain/world'
import { render, screen } from '@/testing/library-fixtures'
import { useSculptSettings } from './sculptSettings'
import { WorldToolsRamp } from './WorldToolsRamp'

const HEIGHTMAP = { assetId: 'Terrain/Hills/height.exr' }

const applyButton = () => screen.getByRole('button', { name: i18n.t('world.rampApply') })

/** The panel offers the ramp where `terrain.ramp` lays it, and refuses where the action would. */
describe('WorldToolsRamp', () => {
  beforeEach(() => {
    useSculptSettings.setState({
      rampEnds: [
        { x: 0, z: 0, y: 0 },
        { x: 4, z: 0, y: 1 },
      ],
    })
  })

  it('offers the ramp on the armed edit layer the stroke may write into', () => {
    const edit = terrainEditLayer({ id: 'edit-1' })
    const terrain = reliefLayer(HEIGHTMAP, { id: 'terrain-1', edits: [edit] })
    render(<WorldToolsRamp terrain={terrain} edit={edit} />)

    expect(applyButton()).toHaveAttribute('aria-disabled', 'false')
  })

  it('refuses an armed edit layer that is locked, as the action does', () => {
    const edit = terrainEditLayer({ id: 'edit-1', locked: true })
    const terrain = reliefLayer(HEIGHTMAP, { id: 'terrain-1', edits: [edit] })
    render(<WorldToolsRamp terrain={terrain} edit={edit} />)

    expect(applyButton()).toHaveAttribute('aria-disabled', 'true')
  })

  it('refuses a terrain whose sculpting is locked, as the action does', () => {
    const edit = terrainEditLayer({ id: 'edit-1' })
    const terrain = reliefLayer(HEIGHTMAP, {
      id: 'terrain-1',
      edits: [edit],
      locked: { sculpt: true, placement: false },
    })
    render(<WorldToolsRamp terrain={terrain} edit={undefined} />)

    expect(applyButton()).toHaveAttribute('aria-disabled', 'true')
  })
})
