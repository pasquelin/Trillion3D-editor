// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { holdPageZoom } from './pageZoom'

const wheel = (ctrlKey: boolean) =>
  new WheelEvent('wheel', { ctrlKey, cancelable: true, bubbles: true })

/** Dispatched on the document, as a page's events are: the guard sits on the window above it. */
function refused(event: Event): boolean {
  document.body.dispatchEvent(event)
  return event.defaultPrevented
}

describe('holdPageZoom', () => {
  let release = () => {}
  afterEach(() => release())

  it('refuses a pinch, as Ctrl + wheel and as Safari’s gesture', () => {
    release = holdPageZoom(window)
    expect(refused(wheel(true))).toBe(true)
    expect(refused(new Event('gesturestart', { cancelable: true, bubbles: true }))).toBe(true)
    expect(refused(new Event('gesturechange', { cancelable: true, bubbles: true }))).toBe(true)
  })

  it('leaves a plain wheel to scroll', () => {
    release = holdPageZoom(window)
    expect(refused(wheel(false))).toBe(false)
  })

  it('still lets a surface that stops the event see it refused, and hears the pinch itself', () => {
    release = holdPageZoom(window)
    let heard = false
    const surface = document.createElement('div')
    document.body.append(surface)
    surface.addEventListener('wheel', event => {
      heard = true
      event.stopPropagation()
    })
    const pinch = wheel(true)
    surface.dispatchEvent(pinch)
    surface.remove()
    expect(heard).toBe(true)
    expect(pinch.defaultPrevented).toBe(true)
  })

  it('lets go when released', () => {
    holdPageZoom(window)()
    expect(refused(wheel(true))).toBe(false)
  })
})
