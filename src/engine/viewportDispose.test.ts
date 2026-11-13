import { describe, expect, it } from 'vitest'
import source from './viewport.ts?raw'

/** What closing a viewport undoes, read as text: the viewport needs a WebGPU world to exist. */
describe('a viewport closed', () => {
  const closing = source.slice(source.indexOf('    dispose() {'))
  const at = (call: string) => closing.indexOf(call)

  // Left on, a post-process material file's wearer outlived the world, and was built again
  // against it on every later edit of the file.
  it("takes its level's post off the world before the world goes", () => {
    expect(at('post.undo()')).toBeGreaterThan(-1)
    expect(at('post.undo()')).toBeLessThan(at('disposeWorld(world)'))
  })

  // Left on, a mesh's material file wearer stayed alive (its node was never destroyed), and was
  // built again on every later edit of the file; its own material and pictures stayed held.
  it("lets its level's objects go, after the post and before the world", () => {
    expect(at('levelSync.clear()')).toBeGreaterThan(at('post.undo()'))
    expect(at('levelSync.clear()')).toBeLessThan(at('disposeWorld(world)'))
  })
})
