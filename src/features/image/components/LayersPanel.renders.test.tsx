// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { Profiler } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render } from '@/testing/library-fixtures'
import type { RowProps } from '@/components/Row'
import { pixelLayer, WHITE } from '@/engines/canvas/canvasState'
import { setLayerOpacity } from '@/engines/canvas/commands'
import { runCanvasCommand } from '@/stores/canvases'
import { useCanvasViews } from '@/stores/canvasViews'
import { PICTURE, resetPictures, showPicture } from './imagePanels-fixtures'
import { LayersPanel } from './LayersPanel'

/**
 * How many times each row of the stack is drawn, by the name it shows: every `LayerRow` draws one
 * `Row`, measured by a Profiler of its own — a row its memo holds is not drawn at all.
 */
const drawn = vi.hoisted(() => new Map<string, number>())
vi.mock('@/components/Row', async original => {
  const real = await original<typeof import('@/components/Row')>()
  const count = (id: string): void => void drawn.set(id, (drawn.get(id) ?? 0) + 1)
  return {
    ...real,
    Row: (props: RowProps) => (
      <Profiler id={props.title} onRender={count}>
        <real.Row {...props} />
      </Profiler>
    ),
  }
})

const background = pixelLayer('bg', 'Fond', WHITE)
const paint = pixelLayer('paint', 'Peinture')
const ink = pixelLayer('ink', 'Encre')

/** Thirty frames of the opacity slider on `id`: one step each, as a drag of the field writes. */
function slideOpacity(id: string): void {
  for (let frame = 1; frame <= 30; frame += 1)
    act(() => void runCanvasCommand(PICTURE, setLayerOpacity(id, 1 - frame / 100)))
}

beforeEach(() => {
  resetPictures()
  drawn.clear()
})

describe('the Layers panel while one layer changes', () => {
  it('draws that layer’s row again, and no other', () => {
    showPicture([background, paint, ink], 'paint')
    render(<LayersPanel />)
    drawn.clear()

    slideOpacity('paint')

    expect(drawn.get('Peinture')).toBe(30)
    expect(drawn.get('Fond')).toBeUndefined()
    expect(drawn.get('Encre')).toBeUndefined()
  })

  it('holds with several layers picked', () => {
    showPicture([background, paint, ink], 'ink')
    useCanvasViews.getState().setPickedLayers(PICTURE, ['paint', 'ink'])
    render(<LayersPanel />)
    drawn.clear()

    slideOpacity('paint')

    expect(drawn.get('Peinture')).toBe(30)
    expect(drawn.get('Fond')).toBeUndefined()
    expect(drawn.get('Encre')).toBeUndefined()
  })
})
