// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { fireEvent, render, screen } from '@/testing/library-fixtures'
import { DEFAULT_BRUSH } from '@/engines/canvas/brush'
import { pixelLayer } from '@/engines/canvas/canvasState'
import type { SelectionMode } from '@/engines/canvas/selectionOps'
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
 * The options bar under the selection tools, the brushes, the shapes and the gradient, and while a
 * filter is being set: the tool's modes, then its settings menu drawn from `toolOptions.ts`.
 * Expected texts are French.
 */

const armed = (tool: ImageToolId) => {
  useCanvasViews.getState().setTool(PICTURE, tool)
  render(<ImageToolOptions path={PICTURE} inset={0} />)
}

/** What a control reads, without the marks that keep each reading apart in Arabic. */
const readOf = (element: HTMLElement) => element.textContent?.replace(/[\u2068\u2069]/g, '') ?? ''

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

  it('reads its tolerance on the bar, in the tool’s menu, and explains it', () => {
    armed('selectWand')
    const menu = control('image.toolSettings.menu')

    expect(readOf(menu)).toContain('Tolérance 32')
    expect(menu.getAttribute('aria-label')).toMatch(/Réglages de l’outil/)
    expect(tipOf(menu)).toMatch(/s’écarter de celle cliquée/)
  })

  it('sets it through the action an agent calls, and puts it back with its reset', () => {
    useCanvasViews.getState().setToolOptions(PICTURE, { tolerance: 80 })
    armed('selectWand')
    fireEvent.click(control('image.toolSettings.menu'))

    fireEvent.change(control('image.tolerance'), { target: { value: '12' } })
    expect(lastInput('image.setTool')).toMatchObject({ path: PICTURE, tolerance: 12 })
    fireEvent.click(screen.getByRole('button', { name: /Revenir à la valeur par défaut/ }))
    expect(lastInput('image.setTool')).toMatchObject({ path: PICTURE, tolerance: 32 })
  })

  it('leaves how it takes pixels to Details: neither contiguity nor sampling on the bar', () => {
    armed('selectWand')
    fireEvent.click(control('image.toolSettings.menu'))

    expect(field('image.contiguous')).toBeNull()
    expect(field('image.antiAlias')).toBeNull()
    expect(field('image.sampleAll')).toBeNull()
    expect(field('image.modifyBy')).toBeNull()
  })

  it('parts its modes from its settings with a rule, as the snap bar parts its groups', () => {
    armed('selectWand')

    const bar = screen.getByRole('toolbar', { name: 'Options de l’outil' })
    expect(bar.querySelectorAll('[aria-hidden="true"].bg-border')).toHaveLength(1)
  })

  it('is not offered under a marquee, which has no tolerance', () => {
    armed('selectRectangle')

    expect(field('image.toolSettings.menu')).toBeNull()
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

  // Any mode but subtract adds: an Add left lit by a marquee lights Add here, as the stroke does.
  it('lights Add under every mode a stroke adds with', () => {
    const adding: SelectionMode[] = ['add', 'intersect']
    for (const mode of adding) {
      useCanvasViews.getState().setToolOptions(PICTURE, { selectionMode: mode })
      armed('selectQuick')
      const add = screen.getAllByRole('button', { name: /Ajouter à la sélection/ }).at(-1)
      expect(add?.getAttribute('aria-pressed')).toBe('true')
    }
  })

  it('offers its brush’s size alone on the bar', () => {
    armed('selectQuick')
    fireEvent.click(control('image.toolSettings.menu'))

    expect(field('image.size')).not.toBeNull()
    expect(field('image.opacity')).toBeNull()
    expect(field('image.sampleAll')).toBeNull()
  })
})

describe('the clone stamp’s options', () => {
  it('offers the brush’s size, hardness and opacity, which it reads', () => {
    armed('clone')
    fireEvent.click(control('image.toolSettings.menu'))

    expect(field('image.size')).not.toBeNull()
    expect(field('image.hardness')).not.toBeNull()
    expect(field('image.opacity')).not.toBeNull()
  })

  it('reads them as the shared fields do: pixels, then decimals', () => {
    armed('clone')

    expect(readOf(control('image.toolSettings.menu'))).toContain('24 px · 0,8 · 1')
    expect(tipOf(control('image.toolSettings.menu'))).toMatch(/tampon/)
  })
})

describe('the healing brushes’ options', () => {
  // A heal takes its tone from around each dab: no opacity to dose it, no strength to set.
  it.each<ImageToolId>(['heal', 'spotHeal'])(
    'offers the %s the brush’s size and hardness alone',
    tool => {
      armed(tool)
      expect(readOf(control('image.toolSettings.menu'))).toContain('24 px · 0,8')
      fireEvent.click(control('image.toolSettings.menu'))

      expect(field('image.size')).not.toBeNull()
      expect(field('image.hardness')).not.toBeNull()
      expect(field('image.opacity')).toBeNull()
      expect(field('image.strength')).toBeNull()
    },
  )

  it('sets the hardness through the action an agent calls', () => {
    armed('spotHeal')
    fireEvent.click(control('image.toolSettings.menu'))

    fireEvent.change(control('image.hardness'), { target: { value: '0.5' } })

    expect(lastInput('image.setTool')).toMatchObject({ path: PICTURE, hardness: 0.5 })
  })
})

describe('the blur and sharpen brushes’ options', () => {
  it('offers the brush’s size and hardness and their own strength, not the opacity', () => {
    armed('blur')
    fireEvent.click(control('image.toolSettings.menu'))

    expect(field('image.size')).not.toBeNull()
    expect(field('image.hardness')).not.toBeNull()
    expect(field('image.strength')).not.toBeNull()
    expect(field('image.opacity')).toBeNull()
  })

  it('reads the strength on the bar as a decimal, and sets it through the action', () => {
    armed('sharpen')
    expect(readOf(control('image.toolSettings.menu'))).toContain('0,5')
    expect(readOf(control('image.toolSettings.menu'))).not.toContain('%')
    fireEvent.click(control('image.toolSettings.menu'))

    fireEvent.change(control('image.strength'), { target: { value: '0.8' } })

    expect(lastInput('image.setTool')).toMatchObject({ path: PICTURE, strength: 0.8 })
  })

  it('is not offered under the brush, which has an opacity instead', () => {
    armed('brush')
    fireEvent.click(control('image.toolSettings.menu'))

    expect(field('image.strength')).toBeNull()
  })
})

describe('the brush’s resets', () => {
  it('puts a setting back to what a fresh tab holds, and leaves one already there inert', () => {
    useCanvasViews.getState().setBrush(PICTURE, { ...DEFAULT_BRUSH, size: 80 })
    armed('brush')
    fireEvent.click(control('image.toolSettings.menu'))

    const resets = screen.getAllByRole('button', { name: /Revenir à la valeur par défaut/ })
    expect(resets.map(reset => reset.getAttribute('aria-disabled'))).toEqual([null, 'true', 'true'])
    fireEvent.click(resets[0] ?? control('image.size'))
    expect(lastInput('image.setTool')).toMatchObject({ path: PICTURE, size: DEFAULT_BRUSH.size })
  })
})

describe('a polygon’s and a star’s points', () => {
  it('sit beside the stroke, read in their own words and put back by their reset', () => {
    useCanvasViews.getState().setToolOptions(PICTURE, { sides: 9 })
    armed('shapeStar')

    expect(readOf(control('image.toolSettings.menu'))).toContain('9 pointes')
    expect(tipOf(control('image.toolSettings.menu'))).toMatch(/branches d’une étoile/)
    fireEvent.click(control('image.toolSettings.menu'))
    expect(field('image.sides')).not.toBeNull()
  })

  it('are not offered for a rectangle', () => {
    armed('shapeRectangle')
    fireEvent.click(control('image.toolSettings.menu'))

    expect(field('image.sides')).toBeNull()
  })
})

describe('the gradient’s options', () => {
  // Its one setting, the opacity, sat behind a menu that would not open with a single row.
  it('opens on its opacity, the one setting it reads', () => {
    armed('gradient')
    fireEvent.click(control('image.toolSettings.menu'))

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

  it('reverses it with a switch of the bar, through the action an agent calls', () => {
    armed('gradient')
    const reverse = screen.getByRole('button', { name: /^Inverser/ })
    expect(reverse.getAttribute('aria-pressed')).toBe('false')
    expect(tipOf(reverse)).toMatch(/couleur d’arrière-plan/)

    fireEvent.click(reverse)

    expect(lastInput('image.setTool')).toMatchObject({ path: PICTURE, reverse: true })
  })

  it('lights the switch while it runs reversed', () => {
    useCanvasViews.getState().setToolOptions(PICTURE, { reverse: true })
    armed('gradient')

    expect(screen.getByRole('button', { name: /^Inverser/ }).getAttribute('aria-pressed')).toBe(
      'true',
    )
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
