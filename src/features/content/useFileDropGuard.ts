import { useEffect } from 'react'
import { carriesDiskFiles } from './dropFiles'

/**
 * Files of the disk land only where a panel draws its drop frame — the Content Browser, the
 * viewport, a field — as in ADS, which has no full-screen layer. Anywhere else the drop is
 * refused: left to the browser, it would open the file in place of the editor. Mount once.
 */
export function useFileDropGuard(): void {
  useEffect(() => {
    const refuse = (event: DragEvent) => {
      // A target that takes the drop said so first: the window hears the event last.
      if (!carriesDiskFiles(event) || event.defaultPrevented || !event.dataTransfer) return
      event.preventDefault()
      event.dataTransfer.dropEffect = 'none'
    }
    const drop = (event: DragEvent) => {
      if (carriesDiskFiles(event) && !event.defaultPrevented) event.preventDefault()
    }
    window.addEventListener('dragover', refuse)
    window.addEventListener('drop', drop)
    return () => {
      window.removeEventListener('dragover', refuse)
      window.removeEventListener('drop', drop)
    }
  }, [])
}
