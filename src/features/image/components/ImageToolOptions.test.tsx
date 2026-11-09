// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { fireEvent, render, screen } from '@/testing/library-fixtures'
import { pixelLayer } from '@/engines/canvas/canvasState'
import { i18n } from '@/i18n/i18n'
import { useCanvasViews } from '@/stores/canvasViews'
import type { ImageToolId } from '../imageTools'
import {
  calls,
  control,
  field,
  lastInput,
  PICTURE,
  recordImageActions,
  resetPictures,
  showPicture,
  tipOf,
} from './imagePanels-fixtures'
import { ImageToolOptions } from './ImageToolOptions'

/**
 * The options bar under the magic wand, the clone stamp and the blur and sharpen brushes, and
 * while a filter is being set. Expected texts are French.
 */

const armed = (tool: ImageToolId) => {
  useCanvasViews.getState().setTool(PICTURE, tool)
  render(<ImageToolOptions path={PICTURE} inset={0} />)
}

beforeAll(recordImageActions)
beforeEach(() => {
  resetPictures()
  showPicture([pixelLayer('wall', 'Mur')], 'wall')
})

describe('the magic wand’s options', () => {
  it('offers the four ways a selection meets the last, as the marquees do', () => {
    armed('selectWand')

    expect(screen.getByRole('button', { name: /Ajouter à la sélection/ })).toBeTruthy()
    expect(screen.getByRole('button', { name: /Intersection avec la sélection/ })).toBeTruthy()
  })

  it('reads its tolerance and contiguity on the bar, and explains them', () => {
    armed('selectWand')
    const menu = control('image.wand.menu')

    expect(menu.textContent).toContain('Tolérance 32 · contiguë')
    expect(tipOf(menu)).toMatch(/s’écarter de celle cliquée/)
  })

  it('sets them through the action an agent calls', () => {
    armed('selectWand')
    fireEvent.click(control('image.wand.menu'))

    fireEvent.click(control('image.contiguous'))

    expect(lastInput('image.setTool')).toMatchObject({ path: PICTURE, contiguous: false })
  })

  it('is not offered under a marquee, which has no tolerance', () => {
    armed('selectRectangle')

    expect(field('image.wand.menu')).toBeNull()
  })

  it('smooths its edge and reads every layer through the action an agent calls', () => {
    armed('selectWand')
    fireEvent.click(control('image.wand.menu'))

    fireEvent.click(control('image.antiAlias'))
    expect(lastInput('image.setTool')).toMatchObject({ path: PICTURE, antiAlias: false })
    fireEvent.click(control('image.sampleAll'))
    expect(lastInput('image.setTool')).toMatchObject({ path: PICTURE, sampleAll: true })
  })

  it('says on the bar when it reads every layer', () => {
    useCanvasViews.getState().setToolOptions(PICTURE, { sampleAll: true })
    armed('selectWand')

    expect(control('image.wand.menu').textContent).toContain('tous les calques')
  })
})

describe('the quick selection’s options', () => {
  it('offers adding and subtracting only, adding lit while the bar holds a new selection', () => {
    armed('selectQuick')

    const add = screen.getByRole('button', { name: /Ajouter à la sélection/ })
    expect(screen.queryByRole('button', { name: /Nouvelle sélection/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /Intersection/ })).toBeNull()
    expect(add.getAttribute('aria-pressed')).toBe('true')
    expect(tipOf(add)).toMatch(/trait de la sélection rapide/)
  })

  // The marquees share the mode: adding again leaves them drawing a new selection, not adding.
  it('gives the marquees back a new selection when Add follows Subtract', () => {
    useCanvasViews.getState().setToolOptions(PICTURE, { selectionMode: 'subtract' })
    armed('selectQuick')

    fireEvent.click(screen.getByRole('button', { name: /Ajouter à la sélection/ }))

    expect(lastInput('image.setTool')).toMatchObject({ path: PICTURE, selectionMode: 'replace' })
  })

  it('offers its brush’s size and whether it reads every layer', () => {
    armed('selectQuick')
    fireEvent.click(control('image.brush.menu'))

    expect(field('image.size')).not.toBeNull()
    expect(field('image.opacity')).toBeNull()
    fireEvent.click(control('image.sampleAll'))
    expect(lastInput('image.setTool')).toMatchObject({ path: PICTURE, sampleAll: true })
  })
})

describe('modifying the selection from the bar', () => {
  it('reads the radius Image › Modify the selection takes, under every selection tool', () => {
    const selecting: ImageToolId[] = ['selectRectangle', 'selectLasso', 'selectWand', 'selectQuick']
    for (const tool of selecting) {
      armed(tool)
      expect(control('image.modify.menu').textContent).toContain('4 px')
      expect(tipOf(control('image.modify.menu'))).toMatch(/Contour progressif/)
    }
  })

  it('sets it through the action an agent calls', () => {
    armed('selectRectangle')
    fireEvent.click(control('image.modify.menu'))

    fireEvent.change(control('image.modifyBy'), { target: { value: '12' } })

    expect(lastInput('image.setTool')).toMatchObject({ path: PICTURE, modifyBy: 12 })
  })

  it('is not offered under a tool that does not select', () => {
    armed('brush')

    expect(field('image.modify.menu')).toBeNull()
  })
})

describe('the clone stamp’s options', () => {
  it('offers the brush’s size, hardness and opacity, which it reads', () => {
    armed('clone')
    fireEvent.click(control('image.brush.menu'))

    expect(field('image.size')).not.toBeNull()
    expect(field('image.hardness')).not.toBeNull()
    expect(field('image.opacity')).not.toBeNull()
  })
})

describe('the healing brushes’ options', () => {
  // A heal takes its tone from around each dab: no opacity to dose it, no strength to set.
  it.each<ImageToolId>(['heal', 'spotHeal'])(
    'offers the %s the brush’s size and hardness alone',
    tool => {
      armed(tool)
      expect(control('image.brush.menu').textContent).toMatch(/24 px · 80/)
      fireEvent.click(control('image.brush.menu'))

      expect(field('image.size')).not.toBeNull()
      expect(field('image.hardness')).not.toBeNull()
      expect(field('image.opacity')).toBeNull()
      expect(field('image.strength')).toBeNull()
    },
  )

  it('sets the hardness through the action an agent calls', () => {
    armed('spotHeal')
    fireEvent.click(control('image.brush.menu'))

    fireEvent.change(control('image.hardness'), { target: { value: '0.5' } })

    expect(lastInput('image.setTool')).toMatchObject({ path: PICTURE, hardness: 0.5 })
  })
})

describe('the blur and sharpen brushes’ options', () => {
  it('offers the brush’s size and hardness and their own strength, not the opacity', () => {
    armed('blur')
    fireEvent.click(control('image.brush.menu'))

    expect(field('image.size')).not.toBeNull()
    expect(field('image.hardness')).not.toBeNull()
    expect(field('image.strength')).not.toBeNull()
    expect(field('image.opacity')).toBeNull()
  })

  it('reads the strength on the bar, and sets it through the action an agent calls', () => {
    armed('sharpen')
    expect(control('image.brush.menu').textContent).toContain('50')
    fireEvent.click(control('image.brush.menu'))

    fireEvent.change(control('image.strength'), { target: { value: '0.8' } })

    expect(lastInput('image.setTool')).toMatchObject({ path: PICTURE, strength: 0.8 })
  })

  it('is not offered under the brush, which has an opacity instead', () => {
    armed('brush')
    fireEvent.click(control('image.brush.menu'))

    expect(field('image.strength')).toBeNull()
  })
})

describe('the gradient’s options', () => {
  // Its one setting, the opacity, sat behind a menu that would not open with a single row.
  it('opens on its opacity, the one setting it reads', () => {
    armed('gradient')
    fireEvent.click(control('image.brush.menu'))

    expect(field('image.opacity')).toBeTruthy()
  })

  it('offers its five kinds, linear lit, each through the action an agent calls', () => {
    armed('gradient')
    const linear = screen.getByRole('button', { name: /Dégradé linéaire/ })
    expect(linear.getAttribute('aria-pressed')).toBe('true')

    fireEvent.click(screen.getByRole('button', { name: /Dégradé radial/ }))

    expect(lastInput('image.setTool')).toMatchObject({ path: PICTURE, gradient: 'radial' })
    for (const name of [/angulaire/, /réfléchi/, /losange/])
      expect(screen.getByRole('button', { name })).toBeTruthy()
  })

  it('reverses it beside its opacity, through the action an agent calls', () => {
    armed('gradient')
    fireEvent.click(control('image.brush.menu'))

    fireEvent.click(control('image.reverse'))

    expect(lastInput('image.setTool')).toMatchObject({ path: PICTURE, reverse: true })
  })

  it('says on the bar when it runs reversed', () => {
    useCanvasViews.getState().setToolOptions(PICTURE, { reverse: true })
    armed('gradient')

    expect(control('image.brush.menu').textContent).toContain('inversé')
  })
})

describe('the options bar while a filter is being set', () => {
  // Armed first: arming another tool lets a filter being set go.
  const filtering = (tool: ImageToolId) => {
    useCanvasViews.getState().setTool(PICTURE, tool)
    useCanvasViews.getState().setFiltering(PICTURE, {
      filter: 'gaussianBlur',
      settings: { radius: 2 },
      layerId: 'wall',
      surface: 'pixels',
    })
    render(<ImageToolOptions path={PICTURE} inset={0} />)
  }
  const apply = () => screen.getByRole('button', { name: /Appliquer le filtre/ })
  const cancel = () => screen.getByRole('button', { name: /Abandonner le filtre/ })

  it('offers ✓ and ✕ alone, whatever the tool: the canvas only pans meanwhile', () => {
    filtering('brush')

    expect(apply()).toBeTruthy()
    expect(cancel()).toBeTruthy()
    expect(field('image.brush.menu')).toBeNull()
    expect(screen.queryByRole('button', { name: /Ajouter à la sélection/ })).toBeNull()
  })

  it('explains each, with its key', () => {
    filtering('move')

    expect(tipOf(apply())).toContain(i18n.t('commands.canvasFilterApply.help'))
    expect(tipOf(apply())).toContain('Entrée')
    expect(tipOf(cancel())).toContain(i18n.t('commands.canvasFilterCancel.help'))
  })

  it('runs their rows of the Filter menu: the filter applied, or let go', () => {
    filtering('move')

    fireEvent.click(apply())
    fireEvent.click(cancel())

    expect(calls.map(call => call.name)).toEqual(['image.applyFilter', 'image.cancelFilter'])
  })

  it('is gone with no filter being set', () => {
    armed('move')

    expect(screen.queryByRole('button', { name: /Appliquer le filtre/ })).toBeNull()
  })
})
