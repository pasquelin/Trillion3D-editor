// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { fireEvent, render, screen } from '@/testing/library-fixtures'
import { i18n } from '@/i18n/i18n'
import { pixelLayer } from '@/engines/canvas/canvasState'
import { ImageColors } from './ImageColors'
import {
  calls,
  control,
  PICTURE,
  recordImageActions,
  resetPictures,
  showPicture,
} from './imagePanels-fixtures'

/** The colour pair at the foot of the tool column. Expected texts are French. */

const t = (key: string) => i18n.t(key)

const draw = () => render(<ImageColors path={PICTURE} />)

const tipOf = (element: HTMLElement) => element.getAttribute('data-tooltip-content') ?? ''

beforeAll(recordImageActions)
beforeEach(() => {
  resetPictures()
  showPicture([pixelLayer('wall', 'Mur')], 'wall')
})

describe('the colour pair', () => {
  // The keys are the keymap's own, read by the pair itself: a remap moves them here too.
  it('explains every control in its tooltip, never only repeating its name', () => {
    draw()
    const swap = screen.getByRole('button', { name: /Échanger/ })
    const reset = screen.getByRole('button', { name: /Couleurs par défaut/ })

    // Each explained as its command is, in the Image menu and the shortcuts list alike.
    expect(tipOf(swap)).toBe(
      'Fait passer la couleur d’arrière-plan au premier plan, et l’inverse. (X)',
    )
    expect(tipOf(reset)).toBe('Remet le noir au premier plan et le blanc à l’arrière-plan. (D)')
    for (const square of [control('image.foreground'), control('image.background')])
      expect(tipOf(square)).not.toBe(square.getAttribute('aria-label'))
  })

  it('says the value of each colour in its square’s tooltip', () => {
    draw()

    expect(tipOf(control('image.foreground'))).toContain('#000000')
    expect(tipOf(control('image.background'))).toContain('#ffffff')
  })

  it('runs the action an agent calls for each control', () => {
    draw()

    fireEvent.click(screen.getByRole('button', { name: /Échanger/ }))
    fireEvent.click(screen.getByRole('button', { name: /Couleurs par défaut/ }))
    fireEvent.change(control('image.foreground'), { target: { value: '#336699' } })

    expect(calls.map(call => call.name)).toEqual([
      'image.swapColors',
      'image.resetColors',
      'image.setColors',
    ])
    expect(t('imageTools.foreground')).toBe(control('image.foreground').getAttribute('aria-label'))
  })
})
