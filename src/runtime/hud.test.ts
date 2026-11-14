// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { createHud } from './hud'

describe('the HUD over the game', () => {
  it('hides its texts and message, and shows them again; the interfaces beside it stay', () => {
    const overlay = document.createElement('div')
    // An interface the game opened in the same overlay: a pause menu.
    const menu = document.createElement('div')
    overlay.append(menu)
    const hud = createHud(overlay)
    hud.text('score', '12')
    hud.message('Ready')
    const root = overlay.querySelector<HTMLElement>('[data-game-hud]')
    hud.show(false)
    expect(root?.style.visibility).toBe('hidden')
    expect(overlay.style.visibility).toBe('')
    expect(menu.style.visibility).toBe('')
    hud.show(true)
    expect(root?.style.visibility).toBe('')
    hud.dispose()
  })
})
