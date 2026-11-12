/** Runs `run` at the next frame the page draws, or a moment later where it draws none (a test). */
export const nextFrame = (run: () => void): void => {
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(run)
  else setTimeout(run, 0)
}
