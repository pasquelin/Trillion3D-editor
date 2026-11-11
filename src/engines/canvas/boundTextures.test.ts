// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { type Renderer, RenderTexture } from 'pixi.js'
import { createHeal } from './healFilter'
import { gradingFor } from './layerFilters'
import { createRetouch } from './retouchFilter'
import { createSoftCut } from './selectionMask'

/**
 * Pixi's real passes, no GPU: a texture destroyed while a pass still holds it is one its bind group
 * warns of — "destroyed while still bound to a shader". Each pass lets go of what it read once it
 * has drawn, and a pass's own table before it goes.
 */

let warned: string[] = []

beforeEach(() => {
  warned = []
  vi.spyOn(console, 'warn').mockImplementation((...said: unknown[]) => {
    warned.push(said.join(' '))
  })
})

afterEach(() => {
  vi.restoreAllMocks()
})

/** What Pixi warned of a texture destroyed under a pass. */
const destroyedBound = () => warned.filter(line => line.includes('still bound to a shader'))

const texture = (side = 16) => RenderTexture.create({ width: side, height: side })

// `as`: the spot healing brush's passes render as they are aimed; nothing here draws anything.
const renderer = { render: () => undefined } as unknown as Renderer

const box = { x: 0, y: 0, width: 16, height: 16 }

/** A dab of a healing brush reading `read`, from `source` when it has one. */
function dabOn(tip: RenderTexture, read: RenderTexture, source: RenderTexture | null) {
  const corner = { x: 0, y: 0 }
  return {
    tip,
    corner,
    centre: { x: 8, y: 8 },
    read: { texture: read, view: read, box },
    source: source && { texture: source, box },
    along: null,
    ahead: null,
  }
}

describe('the textures a pass reads', () => {
  it('are let go of by the healing brush once its dab is drawn', () => {
    const heal = createHeal(false)
    const [surface, tip, read, source] = [texture(), texture(), texture(), texture()]
    heal.start(surface, false)
    heal.tune(4)
    heal.drawHealed(renderer, dabOn(tip, read, source), false, () => true)

    for (const one of [tip, read, source, surface]) one.destroy(true)

    expect(destroyedBound()).toEqual([])
    heal.destroy()
  })

  it('are let go of by the spot healing brush once it has placed its patch', () => {
    const heal = createHeal(true)
    const [surface, tip, read] = [texture(), texture(), texture(32)]
    heal.start(surface, false)
    heal.tune(4)
    heal.drawHealed(renderer, dabOn(tip, read, null), true, () => true)

    surface.destroy(true)

    expect(destroyedBound()).toEqual([])
    heal.destroy()
  })

  it('are let go of by the blur once its dab is drawn', () => {
    const blur = createRetouch('blur', false)
    const [tip, read] = [texture(), texture()]
    const weight = { tip, corner: { x: 0, y: 0 }, strength: 1, read: { texture: read, x: 0, y: 0 } }
    blur.drawWeighed(weight, () => true)

    for (const one of [tip, read]) one.destroy(true)

    expect(destroyedBound()).toEqual([])
    for (const filter of blur.filters) filter.destroy()
  })

  it('are let go of by the soft cut once it has laid its fade', () => {
    const [before, cut] = [texture(), texture()]
    const pass = createSoftCut()
    pass.drawCut(before, cut, () => undefined)

    for (const one of [before, cut]) one.destroy(true)

    expect(destroyedBound()).toEqual([])
    pass.filter.destroy()
  })

  it('is unbound from a tone table before the table goes with its pass', () => {
    const levels = gradingFor('levels')

    levels.destroy()

    expect(destroyedBound()).toEqual([])
  })
})
