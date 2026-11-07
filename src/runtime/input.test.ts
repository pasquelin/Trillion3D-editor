// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { createInput, type GameInput } from './input'

let input: GameInput | null = null

function setup(): { input: GameInput; canvas: HTMLElement } {
  const canvas = document.createElement('canvas')
  document.body.append(canvas)
  input = createInput(document, canvas)
  return { input, canvas }
}

const key = (type: 'keydown' | 'keyup', code: string, typed: string) =>
  document.dispatchEvent(new KeyboardEvent(type, { code, key: typed, bubbles: true }))

afterEach(() => {
  input?.dispose()
  input = null
  document.body.replaceChildren()
})

describe('createInput', () => {
  it('reports a press for one frame and the hold until release', () => {
    const { input } = setup()
    key('keydown', 'KeyE', 'e')
    expect(input.pressed('KeyE')).toBe(true)
    expect(input.down('KeyE')).toBe(true)
    input.endFrame()
    expect(input.pressed('KeyE')).toBe(false)
    expect(input.down('KeyE')).toBe(true)
    key('keyup', 'KeyE', 'e')
    expect(input.released('KeyE')).toBe(true)
    expect(input.down('KeyE')).toBe(false)
    input.endFrame()
    expect(input.released('KeyE')).toBe(false)
  })

  it('does not count an auto-repeat as a new press', () => {
    const { input } = setup()
    key('keydown', 'Space', ' ')
    input.endFrame()
    key('keydown', 'Space', ' ')
    expect(input.pressed('Space')).toBe(false)
  })

  it('names keys by code, by alias and by the character typed', () => {
    const { input } = setup()
    key('keydown', 'KeyQ', 'a') // AZERTY: the key that types "a" sits where QWERTY's Q is
    key('keydown', 'Space', ' ')
    key('keydown', 'Digit1', '&')
    expect(input.down('a')).toBe(true)
    expect(input.down('A')).toBe(true)
    expect(input.down('q')).toBe(false)
    expect(input.down('keyq')).toBe(true)
    expect(input.down('space')).toBe(true)
    expect(input.down('1')).toBe(true)
  })

  it('reads an axis from two keys', () => {
    const { input } = setup()
    key('keydown', 'KeyD', 'd')
    expect(input.axis('KeyA', 'KeyD')).toBe(1)
    key('keydown', 'KeyA', 'a')
    expect(input.axis('KeyA', 'KeyD')).toBe(0)
    key('keyup', 'KeyD', 'd')
    expect(input.axis('KeyA', 'KeyD')).toBe(-1)
  })

  it('tracks mouse buttons and their press edge', () => {
    const { input, canvas } = setup()
    canvas.dispatchEvent(new MouseEvent('pointerdown', { button: 2, bubbles: true }))
    expect(input.mouseDown(2)).toBe(true)
    expect(input.mousePressed(2)).toBe(true)
    expect(input.mouseDown()).toBe(false)
    input.endFrame()
    expect(input.mousePressed(2)).toBe(false)
    document.dispatchEvent(new MouseEvent('pointerup', { button: 2, bubbles: true }))
    expect(input.mouseDown(2)).toBe(false)
  })

  it('lets go of every key when the window loses the focus', () => {
    const { input } = setup()
    key('keydown', 'KeyW', 'w')
    window.dispatchEvent(new Event('blur'))
    expect(input.down('KeyW')).toBe(false)
    expect(input.released('KeyW')).toBe(true)
  })

  it('leaves keys typed into a field to the field', () => {
    const { input } = setup()
    const field = document.createElement('input')
    document.body.append(field)
    field.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyE', key: 'e', bubbles: true }))
    expect(input.down('KeyE')).toBe(false)
  })

  it('reads the named actions of the control maps once a frame', () => {
    const { input } = setup()
    key('keydown', 'KeyW', 'w')
    input.sample()
    expect(input.axis2('move')).toEqual({ x: 0, y: -1 })
    expect(input.axis('accelerate')).toBe(1)
    expect(input.button('handBrake')).toBe(false)
    expect(input.axis('KeyS', 'KeyW')).toBe(1)
  })

  it('keeps a withheld key from the page, and hands it on only as the game feeds it', () => {
    const { input } = setup()
    const heard: string[] = []
    const listen = (event: KeyboardEvent) => heard.push(`${event.type} ${event.code}`)
    document.addEventListener('keydown', listen)
    input.withhold(['KeyW'])
    key('keydown', 'KeyW', 'w')
    key('keydown', 'KeyE', 'e')
    input.feed('keydown', 'KeyW')
    document.removeEventListener('keydown', listen)
    expect(heard).toEqual(['keydown KeyE', 'keydown KeyW'])
    // The scripts read the real key, never the fed one.
    expect(input.down('KeyW')).toBe(true)
    input.feed('keydown', 'KeyS')
    expect(input.down('KeyS')).toBe(false)
  })
})
