// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@/testing/library-fixtures'
import userEvent from '@/testing/userEvent-fixtures'
import { pixelLayer } from '@/engines/canvas/canvasState'
import { useCanvasViews } from '@/stores/canvasViews'
import {
  lastInput,
  PICTURE,
  recordImageActions,
  resetPictures,
  showPicture,
  tipOf,
} from './imagePanels-fixtures'
import { ImageEditor } from './ImageEditor'

/**
 * The tool column of a picture's tab: the clone stamp's button and the two healing brushes beside
 * it, in its menu. Expected texts are French. The engine, which jsdom cannot build, answers
 * nothing.
 */

const fakeEngine = vi.hoisted(() => new Proxy({}, { get: () => (): void => undefined }))
vi.mock('../imageEngines', () => ({ attachEngine: () => undefined, engineAt: () => fakeEngine }))

beforeAll(recordImageActions)
beforeEach(() => {
  resetPictures()
  showPicture([pixelLayer('wall', 'Mur')], 'wall')
})

describe('the clone stamp’s button', () => {
  it('offers the healing brush and the spot healing brush beside the clone stamp, on J and ⇧J', async () => {
    render(<ImageEditor path={PICTURE} />)

    await userEvent.hover(screen.getByRole('button', { name: /Tampon de duplication/ }))

    const rows = await screen.findAllByRole('menuitemradio')
    const clone = rows.find(row => row.textContent?.startsWith('Tampon de duplication'))
    // The clone stamp's row is the one armed: the button opens on it.
    expect(clone).toHaveAttribute('aria-checked', 'true')
    const heal = rows.find(row => /^Correcteur(?! localisé)/.test(row.textContent ?? ''))
    const spot = rows.find(row => row.textContent?.startsWith('Correcteur localisé'))
    if (!heal || !spot) throw new Error('no healing rows')
    expect(spot.textContent).toMatch(/J$/)
    expect(heal.textContent).toMatch(/J$/)
    expect(heal.textContent).not.toBe(spot.textContent)
    // Each row explains what its brush does, not its name again.
    expect(tipOf(heal)).toMatch(/fondu dans la lumière et la couleur/)
    expect(tipOf(spot)).toMatch(/Aucune source à choisir/)
  })

  it('arms each healing brush through the action an agent calls', async () => {
    render(<ImageEditor path={PICTURE} />)

    await userEvent.hover(screen.getByRole('button', { name: /Tampon de duplication/ }))
    const rows = await screen.findAllByRole('menuitemradio')
    const spot = rows.find(row => row.textContent?.startsWith('Correcteur localisé'))
    if (!spot) throw new Error('no spot healing row')
    await userEvent.click(spot)

    expect(lastInput('image.setTool')).toEqual({ path: PICTURE, tool: 'spotHeal' })
  })

  it('wears the healing brush once armed, and arms it again on a click', async () => {
    useCanvasViews.getState().setTool(PICTURE, 'heal')
    render(<ImageEditor path={PICTURE} />)

    const button = screen.getByRole('button', { name: /^Correcteur/ })
    expect(button).toHaveAttribute('aria-pressed', 'true')
    expect(tipOf(button)).toMatch(/Option-clic pour choisir d’où copier/)
    await userEvent.click(button)

    expect(lastInput('image.setTool')).toEqual({ path: PICTURE, tool: 'heal' })
  })
})
