import { describe, expect, it, vi } from 'vitest'
import { emptyLevel, meshActor } from '@/model/factory'
import { NO_ASSETS } from '@/testing/assets-fixtures'
import { testEngine as engine } from '@/testing/engine-fixtures'
import { createLevelSync } from './levelSync'
import { underWay, workFor, worldSettled } from './worldWork'

/** What a world waits for before its picture is taken. */

const turn = () => new Promise(resolve => setTimeout(resolve, 5))

describe('worldSettled', () => {
  it('settles at once for a world nothing is under way for', async () => {
    await worldSettled({})
  })

  it('waits for what a landing starts, and for a failure as for a success', async () => {
    const world = {}
    let second = (): void => {}
    underWay(
      world,
      Promise.resolve().then(() => {
        second = workFor(world)
      }),
    )
    underWay(world, Promise.reject(new Error('unread')))
    const settled = vi.fn()
    void worldSettled(world).then(settled)
    await turn()
    expect(settled).not.toHaveBeenCalled()
    second()
    await turn()
    expect(settled).toHaveBeenCalled()
  })

  it('waits for the pictures of a mesh’s own material', async () => {
    const world = { onFrame: () => () => undefined, invalidate: () => undefined }
    let fail = (_error: Error): void => {}
    const assets = { ...NO_ASSETS, url: () => new Promise<string>((_, reject) => (fail = reject)) }
    const scene = { load: () => Promise.reject(new Error('no model in this test')) }
    const sync = createLevelSync(engine, scene, engine.object.group(), assets, {
      editor: true,
      world,
    })
    const wall = { ...meshActor('box', 'Wall'), id: 'wall' }
    if (wall.kind === 'mesh') wall.material = { ...wall.material, map: 'Images/wall.png' }
    sync.sync({ ...emptyLevel('Main'), actors: [wall] })
    await sync.idle()
    const settled = vi.fn()
    void worldSettled(world).then(settled)
    await turn()
    expect(settled).not.toHaveBeenCalled()
    fail(new Error('no such file'))
    await turn()
    expect(settled).toHaveBeenCalled()
    sync.clear()
  })
})
