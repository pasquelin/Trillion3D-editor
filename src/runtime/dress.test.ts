import { describe, expect, it, vi } from 'vitest'
import { testEngine } from '@/testing/engine-fixtures'
import { dressMesh } from './dress'

describe('dressMesh', () => {
  it('lets go of a geometry another one overtook before it was put on', async () => {
    const scene = new testEngine.Scene()
    const mesh = testEngine.object.mesh(
      testEngine.geometry.box(1, 1, 1),
      testEngine.material.meshBasic({}),
    )
    scene.add(mesh)
    let drawn = () => {}
    const ready = () => new Promise<void>(resolve => (drawn = resolve))
    const [first, overtaken, last] = [1, 2, 3].map(size => testEngine.geometry.box(size, 1, 1))
    if (!first || !overtaken || !last) throw new Error('No geometry')
    const gone = [first, overtaken, last].map(geometry => vi.spyOn(geometry, 'dispose'))

    // A scrub: the first waits for the world, the next two queue behind it, the last winning.
    dressMesh(testEngine, mesh, { geometry: first }, ready)
    dressMesh(testEngine, mesh, { geometry: overtaken }, ready)
    dressMesh(testEngine, mesh, { geometry: last }, ready)
    drawn()
    await expect.poll(() => mesh.geometry).toBe(first)
    drawn()
    await expect.poll(() => mesh.geometry).toBe(last)

    expect(gone.map(spy => spy.mock.calls.length)).toEqual([0, 1, 0])
  })
})
