import { useEffect, type RefObject } from 'react'
import { portalOpenInside } from '@/components/portalAnchors'
import { isComposing } from '@/helpers/composition'
import { useLatest } from './useLatest'

/** The windows and dialogs open now, oldest first. */
const layers: symbol[] = []

/** Whether a window or a dialog is open: the level's shortcuts stay quiet behind it. */
export const modalOpen = () => layers.length > 0

/**
 * Closes a window or a dialog on Escape — the one on top only, so one press never closes a dialog
 * and the window under it; never while an input method composes, nor while a menu opened inside
 * `surface` is the one Escape belongs to (as `useDismiss`).
 */
export function useEscapeClose(onClose: () => void, surface: RefObject<HTMLElement | null>) {
  const close = useLatest(onClose)
  useEffect(() => {
    const layer = Symbol('layer')
    layers.push(layer)
    // Read at the press, before a menu's own dismiss unmounts it: by the bubble the menu is gone,
    // and the window would take an Escape that was the menu's. `[role="menu"]` stands for the
    // context menu, which has no opener to register; any menu over a window was opened from it.
    let menuAtPress = false
    const onPress = (event: KeyboardEvent) => {
      if (event.key === 'Escape')
        menuAtPress =
          portalOpenInside(surface.current) || document.querySelector('[role="menu"]') !== null
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || isComposing(event) || layers.at(-1) !== layer) return
      if (menuAtPress || portalOpenInside(surface.current)) return
      event.preventDefault()
      close.current()
    }
    window.addEventListener('keydown', onPress, true)
    window.addEventListener('keydown', onKey)
    return () => {
      layers.splice(layers.indexOf(layer), 1)
      window.removeEventListener('keydown', onPress, true)
      window.removeEventListener('keydown', onKey)
    }
  }, [close, surface])
}
