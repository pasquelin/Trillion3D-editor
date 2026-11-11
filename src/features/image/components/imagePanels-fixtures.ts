import { registerActions } from '@/core/actions/registry'
import { DEFAULT_CANVAS, type CanvasState, type Layer } from '@/engines/canvas/canvasState'
import { documentId, useFrontDocument } from '@/features/shell/documents'
import { canvasEntryOf, holdCanvas, markCanvasReady, useCanvases } from '@/stores/canvases'
import { useCanvasViews } from '@/stores/canvasViews'
import { IMAGE_ACTIONS } from '../actions'

/**
 * What the image panels' suites share: a picture held and in front, and the image actions with
 * their own names and input schemas, recorded rather than run — the real ones wait for an engine
 * jsdom cannot build. An input the real schema refuses is refused here too, and leaves no record.
 */

export const PICTURE = 'Textures/Wall.png'

export const calls: { name: string; input: unknown }[] = []

export function recordImageActions(): void {
  registerActions(
    IMAGE_ACTIONS.map(def => ({
      ...def,
      unavailable: undefined,
      run: (input: unknown) => {
        calls.push({ name: def.name, input })
      },
    })),
  )
}

/** The last call of `name`'s input, or undefined when it never ran. */
export const lastInput = (name: string): unknown =>
  calls.filter(call => call.name === name).at(-1)?.input

/** Nothing held, nothing in front, nothing recorded: what each case starts from. */
export function resetPictures(): void {
  calls.length = 0
  useCanvases.setState({ entries: {} })
  useCanvasViews.setState({ sessions: {} })
  useFrontDocument.setState({ id: null })
}

/**
 * A picture whose stack is `layers` (bottom first), `active` armed, and what `more` sets — its
 * paths, its slices — its tab in front and its pixels read: what the panels' operations wait for.
 */
export function showPicture(
  layers: Layer[],
  active: string | null,
  more: Partial<Pick<CanvasState, 'paths' | 'slices' | 'depth'>> = {},
): void {
  holdCanvas(PICTURE, { ...DEFAULT_CANVAS, layers, activeLayerId: active, ...more }, [])
  markCanvasReady(canvasEntryOf(PICTURE)?.generation ?? 0)
  useFrontDocument.setState({ id: documentId('image', PICTURE) })
}

/** The control a script drives by `handle` — every field carries one — or null when not drawn. */
export const field = (handle: string): HTMLElement | null =>
  document.querySelector<HTMLElement>(`[data-sc="field:${handle}"]`)

/** The same, which must be drawn. */
export function control(handle: string): HTMLElement {
  const found = field(handle)
  if (!found) throw new Error(`no field ${handle}`)
  return found
}

/** What every tooltip drawn says: a row's sentence sits on its name, not on its control. */
export const tips = (): (string | null)[] =>
  [...document.querySelectorAll('[data-tooltip-content]')].map(one =>
    one.getAttribute('data-tooltip-content'),
  )

/** What a control's tooltip says: the sentence that explains it. */
export const tipOf = (element: Element | null): string =>
  element?.getAttribute('data-tooltip-content') ?? ''
