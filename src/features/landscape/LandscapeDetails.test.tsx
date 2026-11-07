// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { beforeEach, describe, expect, it } from 'vitest'
import { actionNamed, registerActions } from '@/core/actions/registry'
import { startAssetDrag } from '@/helpers/assetDrag'
import { dragTransfer } from '@/helpers/drag-fixtures'
import { i18n } from '@/i18n/i18n'
import { emptyLevel } from '@/model/factory'
import type { ScatterLayer, TerrainEditLayer, WorldLayer } from '@/model/world'
import { DEFAULT_SCATTER_RULES, scatterLayer } from '@/shared/domain/scatter'
import { reliefLayer, terrainEditLayer } from '@/shared/domain/world'
import { useLogStore } from '@/stores/editor'
import { openLevel, useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { fireEvent, render, screen, waitFor, within } from '@/testing/library-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { TERRAIN_ACTIONS } from './actions'
import { LandscapeDetails } from './LandscapeDetails'
import { useLandscapeStore } from './landscapeStore'

const HEIGHTMAP = { assetId: 'Terrain/Hills/height.exr' }
const MODEL = { assetId: 'Models/Rock/manifest.json', weight: 1 }
const TERRAIN = reliefLayer(HEIGHTMAP, { id: 'terrain-1' })

const shown = (key: string) => screen.queryByText(i18n.t(key))

function open(layers: readonly WorldLayer[], armed: ScatterLayer | TerrainEditLayer | null) {
  openLevel('Scenes/Main.scene.json', { ...emptyLevel('Main'), world: { layers } })
  useLandscapeStore.setState({
    armedWorld:
      armed && 'rules' in armed
        ? { kind: 'scatter', id: armed.id }
        : { kind: 'relief', id: 'terrain-1', editId: armed?.id ?? null },
  })
  render(<LandscapeDetails />)
}

function openScatter(patch: Partial<ScatterLayer>, layers: readonly WorldLayer[] = [TERRAIN]) {
  const scatter = scatterLayer({ id: 'scatter-1', assets: [MODEL], ...patch })
  open([...layers, scatter], scatter)
}

/** The line a label names, whichever element the field made its root. */
const lineOf = (key: string): HTMLElement => {
  let line: HTMLElement | null = screen.getByText(i18n.t(key))
  // Every line ends in its reset button, the first one met on the way up.
  while (line && !line.querySelector('button')) line = line.parentElement
  if (!line) throw new Error(`No line for ${key}`)
  return line
}

const tipOf = (key: string) =>
  screen
    .getByText(i18n.t(key))
    .closest('[data-tooltip-content]')
    ?.getAttribute('data-tooltip-content')

/** Whether a line's control is greyed: its reset and its buttons aside, which grey at a default. */
const greyed = (key: string) =>
  lineOf(key).querySelector('[aria-disabled="true"]:not(button)') !== null

const heldScatter = () => {
  const found = useLevelStore.getState().level?.world?.layers.find(one => one.id === 'scatter-1')
  if (found?.kind !== 'scatter') throw new Error('No scatter')
  return found
}

beforeEach(() => {
  useProjectStore.setState({ fs: memoryFileSystem() })
  if (!actionNamed('terrain.updateScatter')) registerActions(TERRAIN_ACTIONS)
})

describe('an edit layer in Details', () => {
  const edit = (sculpt?: TerrainEditLayer['sculpt']) =>
    terrainEditLayer({ id: 'edit-1', ...(sculpt ? { sculpt } : {}) })
  const withEdit = (one: TerrainEditLayer) =>
    open([reliefLayer(HEIGHTMAP, { id: 'terrain-1', edits: [one] })], one)

  it('greys its strength while it has sculpted nothing, and says what to do', () => {
    withEdit(edit())
    expect(greyed('world.alpha')).toBe(true)
    expect(tipOf('world.alpha')).toContain(i18n.t('world.needs.sculptEdit'))
  })

  it('takes a strength once it holds a sculpt', () => {
    withEdit(edit({ chunks: [{ column: 0, row: 0, payload: 'AAAA' }] }))
    expect(greyed('world.alpha')).toBe(false)
  })
})

describe('a scatter layer in Details', () => {
  it('greys its rules until it has a model: with none, no rule places a prop', () => {
    openScatter({ assets: [] })
    expect(shown('world.assets')).not.toBeNull()
    expect(greyed('world.density')).toBe(true)
    expect(greyed('world.minScale')).toBe(true)
    expect(tipOf('world.density')).toContain(i18n.t('world.needs.addModel'))
  })

  it('takes its rules once it has a model', () => {
    openScatter({})
    expect(greyed('world.density')).toBe(false)
    expect(greyed('world.minScale')).toBe(false)
    expect(shown('world.limits')).not.toBeNull()
  })

  it('greys every rule and the weight on a locked layer, as the action refuses them', () => {
    openScatter({ locked: true })
    expect(greyed('world.density')).toBe(true)
    expect(greyed('world.seed')).toBe(true)
    expect(screen.getByRole('spinbutton', { name: i18n.t('world.assetWeight') })).toHaveAttribute(
      'aria-disabled',
      'true',
    )
    expect(screen.getByRole('button', { name: i18n.t('world.removeAsset') })).toHaveAttribute(
      'aria-disabled',
      'true',
    )
    expect(tipOf('world.density')).toContain(i18n.t('world.needs.unlockLayer'))
  })

  it('greys every rule of a hidden layer', () => {
    openScatter({ enabled: false })
    expect(greyed('world.spacing')).toBe(true)
    expect(tipOf('world.spacing')).toContain(i18n.t('world.needs.showLayer'))
  })

  it('greys the other rules at a density of 0, never the density', () => {
    openScatter({ rules: { ...DEFAULT_SCATTER_RULES, density: 0 } })
    expect(greyed('world.density')).toBe(false)
    expect(greyed('world.spacing')).toBe(true)
  })

  it('greys what only a terrain gives a meaning to where no terrain is shown', () => {
    openScatter({}, [{ ...TERRAIN, enabled: false }])
    expect(greyed('world.followRelief')).toBe(true)
    expect(greyed('world.slopeAlign')).toBe(true)
    expect(greyed('world.tilt')).toBe(false)
    expect(tipOf('world.slopeAlign')).toContain(i18n.t('world.needs.needTerrain'))
  })

  it('takes them over a terrain', () => {
    openScatter({})
    expect(greyed('world.followRelief')).toBe(false)
    expect(greyed('world.slopeAlign')).toBe(false)
  })

  it('offers no switch for a collision the game never builds', () => {
    openScatter({ collision: true })
    const names = screen.getAllByRole('checkbox').map(box => box.getAttribute('aria-label'))
    expect(names).toHaveLength(2)
  })

  it('greys the rest at crossed altitudes, leaving the limits free to uncross them', () => {
    openScatter({ rules: { ...DEFAULT_SCATTER_RULES, altitudeMin: 10, altitudeMax: 5 } })
    expect(greyed('world.density')).toBe(true)
    expect(tipOf('world.density')).toContain(i18n.t('world.needs.crossedLimits'))
    fireEvent.click(screen.getByRole('button', { name: i18n.t('world.limits') }))
    expect(greyed('world.altitudeMin')).toBe(false)
    expect(greyed('world.altitudeMax')).toBe(false)
  })

  it('says past which density nothing changes, where the spacing caps it under the slider', () => {
    openScatter({ rules: { ...DEFAULT_SCATTER_RULES, spacing: 2 } })
    expect(tipOf('world.density')).toBe(i18n.t('world.densityCappedHint', { most: '0,25' }))
  })

  it('says nothing of a ceiling the slider cannot reach', () => {
    openScatter({ rules: { ...DEFAULT_SCATTER_RULES, spacing: 0.5 } })
    expect(tipOf('world.density')).toBe(i18n.t('world.densityHint'))
  })

  it('folds its limits, and they keep slope within one span', () => {
    openScatter({})
    expect(shown('world.altitudeMin')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: i18n.t('world.limits') }))
    expect(shown('world.altitudeMin')).not.toBeNull()
    expect(shown('world.slopeRange')).not.toBeNull()
    expect(screen.getByRole('slider', { name: i18n.t('world.slopeMax') })).toBeDefined()
  })
})

describe('following the relief', () => {
  it('reads every stored value that follows as on', () => {
    openScatter({ followRelief: 'layer' })
    const box = within(lineOf('world.followRelief')).getByRole('checkbox')
    expect(box.matches(':checked')).toBe(true)
  })

  it('writes the default back when ticked, and none when unticked', async () => {
    openScatter({ followRelief: 'none' })
    const box = within(lineOf('world.followRelief')).getByRole('checkbox')
    expect(box.matches(':checked')).toBe(false)

    fireEvent.click(box)
    await waitFor(() => expect(heldScatter().followRelief).toBe('brush'))
    fireEvent.click(within(lineOf('world.followRelief')).getByRole('checkbox'))
    await waitFor(() => expect(heldScatter().followRelief).toBe('none'))
  })
})

describe('the reset of a rule', () => {
  const resetOf = (key: string) =>
    within(lineOf(key)).getByRole('button', { name: i18n.t('inspector.reset') })

  it('stays inert at the default', () => {
    openScatter({})
    expect(resetOf('world.density')).toHaveAttribute('aria-disabled', 'true')
  })

  it('puts the rule back on the default new layers get', async () => {
    openScatter({ rules: { ...DEFAULT_SCATTER_RULES, density: 0.5 } })
    fireEvent.click(resetOf('world.density'))
    await waitFor(() => expect(heldScatter().rules.density).toBe(DEFAULT_SCATTER_RULES.density))
  })
})

describe('the models of a scatter layer', () => {
  it('can be removed, the file staying where it is', async () => {
    openScatter({})
    fireEvent.click(screen.getByRole('button', { name: i18n.t('world.removeAsset') }))
    await waitFor(() => expect(heldScatter().assets).toEqual([]))
  })

  it('names the weight rather than the model a second time', () => {
    openScatter({})
    expect(screen.getByRole('spinbutton', { name: i18n.t('world.assetWeight') })).toBeDefined()
  })

  const dropModel = () => {
    const dataTransfer = dragTransfer()
    startAssetDrag({ dataTransfer }, { id: 'Models/Tree/manifest.json', type: 'model' })
    fireEvent.drop(screen.getByText(i18n.t('world.dropAsset')), { dataTransfer })
  }

  it('takes a dropped model, on a hidden layer too: the list is how a layer is built', async () => {
    openScatter({ enabled: false })
    dropModel()
    await waitFor(() => expect(heldScatter().assets).toHaveLength(2))
  })

  it('refuses a drop on a locked layer, saying what to do', async () => {
    openScatter({ locked: true })
    dropModel()
    const said = i18n.t('world.needs.unlockLayer')
    await waitFor(() =>
      expect(useLogStore.getState().entries.map(entry => entry.text)).toContain(said),
    )
    expect(heldScatter().assets).toHaveLength(1)
  })

  it('frees the weights when they are all 0: they are the way out', () => {
    openScatter({ assets: [{ ...MODEL, weight: 0 }] })
    expect(
      screen.getByRole('spinbutton', { name: i18n.t('world.assetWeight') }),
    ).not.toHaveAttribute('aria-disabled', 'true')
    expect(greyed('world.density')).toBe(true)
  })
})

describe('the seed’s die', () => {
  const die = () => screen.getByRole('button', { name: i18n.t('world.regenerate') })

  it('rolls while the rules act', () => {
    openScatter({})
    expect(die()).not.toHaveAttribute('aria-disabled', 'true')
  })

  it('waits with the seed, saying on what', () => {
    openScatter({ rules: { ...DEFAULT_SCATTER_RULES, density: 0 } })
    expect(die()).toHaveAttribute('aria-disabled', 'true')
    expect(die().getAttribute('data-tooltip-content')).toContain(i18n.t('world.density'))
  })
})

describe('a terrain in Details', () => {
  const openTerrain = (patch: Partial<typeof TERRAIN>) => open([{ ...TERRAIN, ...patch }], null)
  const PLACE = ['world.sizeX', 'world.sizeZ', 'world.originX', 'world.originZ']
  const HEIGHTS = ['world.elevationMin', 'world.elevationMax']

  it('takes every change when shown and unlocked', () => {
    openTerrain({})
    for (const key of [...PLACE, ...HEIGHTS]) expect(greyed(key), key).toBe(false)
  })

  it('greys where it stands under the placement padlock, saying so', () => {
    openTerrain({ locked: { sculpt: false, placement: true } })
    for (const key of PLACE) {
      expect(greyed(key), key).toBe(true)
      expect(tipOf(key), key).toContain(i18n.t('world.needs.unlockPlacement'))
    }
    for (const key of HEIGHTS) expect(greyed(key), key).toBe(false)
  })

  it('greys its heights under the sculpt padlock, saying so', () => {
    openTerrain({ locked: { sculpt: true, placement: false } })
    for (const key of HEIGHTS) {
      expect(greyed(key), key).toBe(true)
      expect(tipOf(key), key).toContain(i18n.t('world.needs.unlockSculpt'))
    }
    for (const key of PLACE) expect(greyed(key), key).toBe(false)
  })

  it('greys every row while its eye is off', () => {
    openTerrain({ enabled: false })
    for (const key of [...PLACE, ...HEIGHTS]) {
      expect(greyed(key), key).toBe(true)
      expect(tipOf(key), key).toContain(i18n.t('world.needs.showTerrain'))
    }
  })
})
