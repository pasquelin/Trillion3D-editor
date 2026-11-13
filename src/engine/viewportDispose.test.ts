import { describe, expect, it } from 'vitest'
import source from './viewport.ts?raw'

/** What closing a viewport undoes, read as text: the viewport needs a WebGPU world to exist. */
describe('a viewport closed', () => {
  // Left on, a post-process material file's wearer outlived the world, and was built again
  // against it on every later edit of the file.
  it("takes its level's post off the world before the world goes", () => {
    const closing = source.slice(source.indexOf('    dispose() {'))
    const undone = closing.indexOf('post.undo()')
    expect(undone).toBeGreaterThan(-1)
    expect(undone).toBeLessThan(closing.indexOf('disposeWorld(world)'))
  })
})
