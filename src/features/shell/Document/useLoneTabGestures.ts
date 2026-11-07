import { useEffect, type RefObject } from 'react'

/**
 * A floating group's lone tab is its title bar: it lets presses through to the bar under it, which
 * moves the window (`dockview-theme.css`). So what the tab itself answers, its menu and its
 * rename, is handed on from that bar.
 */
export function useLoneTabGestures(host: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const element = host.current
    if (!element) return
    const handOn = (event: MouseEvent) => {
      const { target } = event
      if (!(target instanceof Element) || !target.matches('.dv-void-container')) return
      const tab = target
        .closest('.dv-groupview-floating')
        ?.querySelector('.dv-tab:only-child [data-document-title]')
      if (!tab) return
      event.preventDefault()
      tab.dispatchEvent(new MouseEvent(event.type, event))
    }
    element.addEventListener('contextmenu', handOn)
    element.addEventListener('dblclick', handOn)
    return () => {
      element.removeEventListener('contextmenu', handOn)
      element.removeEventListener('dblclick', handOn)
    }
  }, [host])
}
