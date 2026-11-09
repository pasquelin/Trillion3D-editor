// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { fireEvent, render, within } from '@/testing/library-fixtures'
import { pixelLayer } from '@/engines/canvas/canvasState'
import { i18n } from '@/i18n/i18n'
import { useCanvasViews } from '@/stores/canvasViews'
import type { FilterSettings, PendingFilter } from '../filterSettings'
import { FILTER_WORDS } from './filterWords'
import {
  calls,
  control,
  field,
  lastInput,
  PICTURE,
  recordImageActions,
  resetPictures,
  showPicture,
} from './imagePanels-fixtures'
import { ImageDetails } from './ImageDetails'

/**
 * A filter being set, at the top of the picture's Details: its rows, drawn from the shared ones,
 * each the action an agent calls. Expected texts are French.
 */

const t = (key: string) => i18n.t(key)

const tipOf = (element: Element | null) => element?.getAttribute('data-tooltip-content') ?? ''

/** `filter` being set on the picture with `settings`, its Details drawn. */
function setting(filter: PendingFilter['filter'], settings: FilterSettings) {
  const pending = { filter, settings, layerId: 'wall', surface: 'pixels' as const }
  useCanvasViews.getState().setFiltering(PICTURE, pending)
  return render(<ImageDetails path={PICTURE} />)
}

/** The row around the control `handle` names: its label, its value, its reset. */
function rowOf(handle: string): HTMLElement {
  const row = control(handle).closest('label')
  if (!row) throw new Error(`no row around ${handle}`)
  return row
}

beforeAll(recordImageActions)
beforeEach(() => {
  resetPictures()
  // 1024 × 1024, as `DEFAULT_CANVAS` is: Offset's sliders reach across it.
  showPicture([pixelLayer('wall', 'Mur')], 'wall')
})

describe('a filter being set, in Details', () => {
  it('is not there while none is being set', () => {
    render(<ImageDetails path={PICTURE} />)

    expect(document.querySelector('[data-sc="section:image.filter"]')).toBeNull()
  })

  it('comes first, named after the filter, saying how it is applied and let go', () => {
    const { container } = setting('gaussianBlur', { radius: 2 })

    const sections = [...container.querySelectorAll('[data-sc^="section:"]')]
    expect(sections[0]?.getAttribute('data-sc')).toBe('section:image.filter')
    expect(sections[0]?.textContent).toContain(t(FILTER_WORDS.gaussianBlur.name))
    expect(container.textContent).toContain(t('imageFilter.pending'))
  })

  it('sets a number with a slider, its value read beside it, explained in its filter’s words', () => {
    setting('unsharpMask', { amount: 150, radius: 1, threshold: 0 })
    const row = rowOf('image.filter.amount')

    expect(control('image.filter.amount').getAttribute('type')).toBe('range')
    expect(row.textContent).toContain('150')
    expect(tipOf(row.querySelector('[data-tooltip-content]'))).toContain(
      'Combien de détail est ajouté',
    )
    fireEvent.change(control('image.filter.amount'), { target: { value: '220' } })

    expect(lastInput('image.setFilter')).toEqual({ path: PICTURE, amount: 220 })
  })

  it('resets a setting to the filter’s default through the same action', () => {
    setting('unsharpMask', { amount: 150, radius: 1, threshold: 0 })

    fireEvent.click(
      within(rowOf('image.filter.amount')).getByRole('button', { name: t('inspector.reset') }),
    )

    expect(lastInput('image.setFilter')).toEqual({ path: PICTURE, amount: 100 })
  })

  it('sets a choice and a switch with the shared rows', () => {
    setting('addNoise', { amount: 10, distribution: 'uniform', monochromatic: false, seed: 1 })

    fireEvent.change(control('image.filter.distribution'), { target: { value: 'gaussian' } })
    fireEvent.click(control('image.filter.monochromatic'))

    expect(calls.filter(call => call.name === 'image.setFilter').map(call => call.input)).toEqual([
      { path: PICTURE, distribution: 'gaussian' },
      { path: PICTURE, monochromatic: true },
    ])
  })

  // Past the picture's side, Offset brings the same pixels round again.
  it('reaches Offset’s sliders across the picture, not across the largest one', () => {
    setting('offset', { horizontal: 4, vertical: 2, edges: 'wrap' })

    expect(control('image.filter.horizontal').getAttribute('max')).toBe('1024')
    expect(control('image.filter.vertical').getAttribute('min')).toBe('-1024')
    expect(field('image.filter.edges')).not.toBeNull()
  })
})
