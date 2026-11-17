import { describe, expect, it, vi } from 'vitest'
import { cineLoaded, loadFilmCamera, onCineLoaded, type Engine } from './loadEngine'

/** An engine whose film camera is fetched by `cine`; `as`: its camera family is all a fetch reads. */
const fetching = (cine: () => Promise<unknown>) => ({ camera: { cine } }) as unknown as Engine

// One module per test file: this one starts with no film camera fetched.
describe('the film camera, fetched apart from the engine', () => {
  // What read a lens before it came — Details — read it again only once told.
  it('tells who waits for it once it is in, a fetch that failed telling no one', async () => {
    const heard = vi.fn(() => cineLoaded())
    onCineLoaded(heard)

    const failing = fetching(async () => {
      throw new Error('offline')
    })
    await expect(loadFilmCamera(failing)).rejects.toThrow('offline')
    expect(heard).not.toHaveBeenCalled()

    const engine = fetching(async () => ({}))
    await loadFilmCamera(engine)
    await loadFilmCamera(engine)
    expect(heard).toHaveBeenCalledOnce()
    expect(heard).toHaveReturnedWith(true)
  })
})
