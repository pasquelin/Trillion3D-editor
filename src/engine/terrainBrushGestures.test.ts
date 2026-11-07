// @vitest-environment jsdom
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { actionNamed, registerActions } from '@/core/actions/registry'
import { TERRAIN_ACTIONS } from '@/features/landscape/actions'
import { useLandscapeStore } from '@/features/landscape/landscapeStore'
import { createSizeDrag } from './terrainBrushGestures'

/** jsdom has no PointerEvent: a MouseEvent of the pointer's type carries what the drag reads. */
const pointer = (type: string, init: MouseEventInit) =>
  new MouseEvent(type, { bubbles: true, cancelable: true, ...init })

const settle = () => new Promise(resolve => setTimeout(resolve, 0))

beforeAll(() => {
  if (!actionNamed('terrain.setBrush')) registerActions(TERRAIN_ACTIONS)
})

beforeEach(() => {
  useLandscapeStore.setState({ sculptRadius: 10, sculptFalloff: 0.5 })
})

describe('Ctrl+Alt and a drag on the viewport', () => {
  it('doubles the brush every 150 px right and fades it as it goes up', async () => {
    const canvas = document.createElement('canvas')
    document.body.append(canvas)
    const drag = createSizeDrag(canvas, () => true)
    canvas.dispatchEvent(
      pointer('pointerdown', {
        button: 2,
        ctrlKey: true,
        altKey: true,
        clientX: 100,
        clientY: 100,
      }),
    )
    window.dispatchEvent(pointer('pointermove', { clientX: 250, clientY: 70 }))
    await settle()
    expect(useLandscapeStore.getState().sculptRadius).toBe(20)
    expect(useLandscapeStore.getState().sculptFalloff).toBe(0.6)
    window.dispatchEvent(pointer('pointerup', {}))
    window.dispatchEvent(pointer('pointermove', { clientX: 400, clientY: 70 }))
    await settle()
    expect(useLandscapeStore.getState().sculptRadius).toBe(20)
    drag.dispose()
    canvas.remove()
  })

  it('leaves a press without both keys, or with no brush in hand, to the camera', async () => {
    const canvas = document.createElement('canvas')
    document.body.append(canvas)
    const drag = createSizeDrag(canvas, () => false)
    canvas.dispatchEvent(
      pointer('pointerdown', { button: 2, ctrlKey: true, altKey: true, clientX: 0 }),
    )
    window.dispatchEvent(pointer('pointermove', { clientX: 300 }))
    await settle()
    expect(useLandscapeStore.getState().sculptRadius).toBe(10)
    drag.dispose()
    canvas.remove()
  })
})
