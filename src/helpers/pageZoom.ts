/**
 * Keeps a trackpad's pinch from zooming the page: an editor is a window of panels, and a graph
 * or a viewport under the fingers is what they mean to zoom.
 *
 * A pinch reaches a page as a wheel event with Ctrl held (as Ctrl + wheel does on a mouse), and in
 * Safari as gesture events. Only the browser's reaction is refused: the surfaces that zoom still
 * receive the event. Seen first (`capture`), so a surface stopping the event cannot let the page
 * zoom. ⌘+ and ⌘- stay the browser's, for whoever needs the page larger to read it.
 */
export function holdPageZoom(target: Window): () => void {
  const refuse = (event: Event) => event.preventDefault()
  const onWheel = (event: WheelEvent) => {
    if (event.ctrlKey) event.preventDefault()
  }
  target.addEventListener('wheel', onWheel, { capture: true, passive: false })
  target.addEventListener('gesturestart', refuse, { capture: true })
  target.addEventListener('gesturechange', refuse, { capture: true })
  return () => {
    target.removeEventListener('wheel', onWheel, { capture: true })
    target.removeEventListener('gesturestart', refuse, { capture: true })
    target.removeEventListener('gesturechange', refuse, { capture: true })
  }
}
