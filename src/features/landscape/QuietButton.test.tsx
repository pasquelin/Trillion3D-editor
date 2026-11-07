// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { emptyLevel } from '@/model/factory'
import { addFoliageVolume } from '@/model/foliageEdits'
import { i18n } from '@/i18n/i18n'
import { scatterLayer } from '@/shared/domain/scatter'
import { reliefLayer } from '@/shared/domain/world'
import { act } from '@/core/actions/registry'
import { foliageVolume } from '@/features/foliage/foliageDefaults'
import { FoliageDetails } from '@/features/foliage/FoliageDetails'
import { useFoliageStore } from '@/features/foliage/foliageStore'
import { openLevel } from '@/stores/level'
import { fireEvent, render, screen } from '@/testing/library-fixtures'
import { WorldToolsGenerate } from './WorldToolsGenerate'
import { WorldToolsScatterActions } from './WorldToolsScatterActions'

vi.mock('@/core/actions/registry', async original => ({
  ...(await original<typeof import('@/core/actions/registry')>()),
  act: vi.fn(),
}))

const button = (key: string) => screen.getByRole('button', { name: i18n.t(key) })

/** The tooltip a person reads on it: the reason, on a button that still takes the pointer. */
const tipOf = (element: HTMLElement) => element.getAttribute('data-tooltip-content')

function expectQuiet(element: HTMLElement, why: string) {
  expect(element).toHaveAttribute('aria-disabled', 'true')
  expect(element).not.toHaveAttribute('disabled')
  expect(tipOf(element)).toBe(i18n.t(why))
}

const TERRAIN = { assetId: 'Terrain/Hills/height.exr' }

/** A button that cannot run still says why: `aria-disabled`, never `disabled`. */
describe('the world tools’ buttons that cannot run', () => {
  beforeEach(() => vi.mocked(act).mockClear())

  it('says why Generate the relief refuses a locked terrain', () => {
    const terrain = reliefLayer(TERRAIN, { id: 't', locked: { sculpt: true, placement: false } })
    render(<WorldToolsGenerate terrain={terrain} />)
    expectQuiet(button('world.generateRelief'), 'world.generateReliefLocked')
  })

  it('says why the scatter mask’s two commands refuse a locked layer', () => {
    render(<WorldToolsScatterActions scatter={scatterLayer({ id: 's', locked: true })} />)
    expectQuiet(button('world.clearMask'), 'world.scatterMaskLocked')
    expectQuiet(button('world.generateAutomatically'), 'world.scatterMaskLocked')
  })

  it('says there is no mask to clear, and a press then does nothing', () => {
    render(<WorldToolsScatterActions scatter={scatterLayer({ id: 's' })} />)
    const clear = button('world.clearMask')
    expectQuiet(clear, 'world.clearMaskNone')
    fireEvent.click(clear)
    expect(act).not.toHaveBeenCalled()
  })

  it('dims Resimulate with no type, says why, and runs nothing', () => {
    const volume = foliageVolume({ id: 'v', tag: 1, types: [] })
    openLevel('Scenes/Main.scene.json', addFoliageVolume(emptyLevel('Main'), volume))
    useFoliageStore.setState({ current: 'v' })
    render(<FoliageDetails />)
    const resimulate = button('foliage.resimulate')
    expectQuiet(resimulate, 'foliage.resimulateNeedsTypes')
    // Dimmed as every other refusing button: the class is what a person sees.
    expect(resimulate.className).toContain('aria-disabled:opacity-40')
    fireEvent.click(resimulate)
    expect(act).not.toHaveBeenCalledWith('foliage.resimulate', expect.anything())
  })
})
