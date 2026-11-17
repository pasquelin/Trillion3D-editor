import { describe, expect, it, vi } from 'vitest'
import type { Object3D, World } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import { drawnBetween, earsFor, hearingFor } from './worldEars'

type Cast = { reach: number; skip: readonly Object3D[]; lineThreshold?: number }

/** A world whose ray query answers `hit` (then each of `later`, the last one for ever), and
 *  notes the rays and what they pass by. */
function drawn(hit: object | null, ...later: (object | null)[]) {
  const answers = [hit, ...later]
  const raycast = vi.fn(async (_ray: unknown, _options: Cast) =>
    answers.length > 1 ? (answers.shift() ?? null) : (answers[0] ?? null),
  )
  const ray = vi.fn((origin: unknown, way: unknown) => ({ origin, way }))
  const vector3 = vi.fn((x: number, y: number, z: number) => ({ x, y, z }))
  // as: the test's engine and world carry only the ray query the occlusion calls
  const engine = { math: { ray, vector3 } } as unknown as Engine
  const world = { raycast } as unknown as World
  return { raycast, vector3, engine, world }
}

/** A node, as far as the occlusion hands it to the ray as something to pass by. */
// as: the ray only receives it in a list, and never reads it
const node = () => ({}) as unknown as Object3D

describe('the occlusion of a game’s sounds', () => {
  it('casts one ray, short of the sound itself, passing by what it is told', async () => {
    const test = drawn({ distance: 3 })
    const mine = node()
    const ears = node()
    const blocked = await drawnBetween(test.engine, test.world, owner => [
      ...(owner ? [owner] : []),
      ears,
    ])([0, 0, 0], [10, 0, 0], mine)
    expect(blocked).toBe(true)
    expect(test.raycast).toHaveBeenCalledTimes(1)
    const [, options] = test.raycast.mock.calls[0] ?? []
    expect(options?.reach).toBeCloseTo(9.9)
    expect(options?.skip).toEqual([mine, ears])
    expect(options?.lineThreshold).toBe(0)
    expect(test.vector3).toHaveBeenCalledWith(1, 0, 0)
  })

  it('does not count an instanced mesh, grass or foliage, as a wall', async () => {
    const test = drawn({ distance: 3, instanceId: 7, object: node() })
    expect(await drawnBetween(test.engine, test.world, () => [])([0, 0, 0], [10, 0, 0])).toBe(false)
  })

  it('reaches the wall behind grass: the instanced mesh is passed by and the ray cast again', async () => {
    const grass = node()
    const test = drawn(
      { distance: 3, instanceId: 7, object: grass },
      { distance: 6, object: node() },
    )
    const cast = drawnBetween(test.engine, test.world, () => [])
    expect(await cast([0, 0, 0], [10, 0, 0])).toBe(true)
    expect(test.raycast).toHaveBeenCalledTimes(2)
    const [, second] = test.raycast.mock.calls[1] ?? []
    expect(second?.skip).toContain(grass)
  })

  it('is clear on a miss, which the engine answers null, as it does with no session yet', async () => {
    const test = drawn(null)
    expect(await drawnBetween(test.engine, test.world, () => [])([0, 0, 0], [10, 0, 0])).toBe(false)
  })

  it('casts nothing for a sound at the listener', async () => {
    const test = drawn({ distance: 0 })
    const cast = drawnBetween(test.engine, test.world, () => [])
    expect(await cast([0, 0, 0], [0.1, 0, 0])).toBe(false)
    expect(test.raycast).not.toHaveBeenCalled()
  })
})

/** A node under `parent`, as far as the ears' walks read one. */
// as: the walks read only the parent
const under = (parent: Object3D | null) => ({ parent }) as unknown as Object3D

describe('what an occlusion ray passes by', () => {
  const worldOf = (scene: Object3D, camera: Object3D, listenerNode: Object3D | null) =>
    // as: the test's world carries only the scene, the camera and the listener's node
    ({ scene, camera, listener: { node: listenerNode } }) as unknown as World

  it('is the sound’s node and the ears’ actor, a hull above an avatar staying a wall', () => {
    const scene = under(null)
    const hull = under(scene)
    const avatar = under(hull)
    const head = under(avatar)
    const mine = under(scene)
    const ears = earsFor(worldOf(scene, under(scene), head), { actors: new Set([hull, avatar]) })
    ears.refresh()
    expect(ears.skip(mine)).toEqual([mine, avatar])
    expect(ears.skip()).toEqual([avatar])
  })

  it('follows the camera when the listener has no node: the avatar the camera hangs on', () => {
    const scene = under(null)
    const avatar = under(scene)
    const camera = under(avatar)
    const ears = earsFor(worldOf(scene, camera, null), { actors: new Set([avatar]) })
    ears.refresh()
    expect(ears.skip()).toEqual([avatar])
  })

  it('skips the whole avatar when the ears are the camera of a rig not parented to it', () => {
    const scene = under(null)
    const camera = under(scene)
    const avatar = under(scene)
    const ears = earsFor(worldOf(scene, camera, null), { avatar: () => avatar })
    ears.refresh()
    expect(ears.skip()).toEqual([camera, avatar])
  })

  it('skips the whole avatar when the ears are a part of it, below its nearest actor', () => {
    const scene = under(null)
    const avatar = under(scene)
    const body = under(avatar)
    const head = under(body)
    const ears = earsFor(worldOf(scene, under(scene), head), {
      actors: new Set([body]),
      avatar: () => avatar,
    })
    ears.refresh()
    expect(ears.skip()).toEqual([body, avatar])
  })

  it('skips no avatar that is detached from the scene or destroyed', () => {
    const scene = under(null)
    const camera = under(scene)
    const detached = under(null)
    const destroyed = {
      get parent(): Object3D | null {
        throw new Error('destroyed')
      },
      // as: a destroyed node refuses to be read, which is all the walk meets of it
    } as unknown as Object3D
    for (const avatar of [detached, destroyed]) {
      const ears = earsFor(worldOf(scene, camera, null), { avatar: () => avatar })
      ears.refresh()
      expect(ears.skip()).toEqual([camera])
    }
  })

  it('leaves a destroyed owner out of the list', () => {
    const scene = under(null)
    const camera = under(scene)
    const destroyed = {
      get parent(): Object3D | null {
        throw new Error('destroyed')
      },
      // as: a destroyed node refuses to be read, which is all the walk meets of it
    } as unknown as Object3D
    const ears = earsFor(worldOf(scene, camera, null))
    ears.refresh()
    expect(ears.skip(destroyed)).toEqual([camera])
  })

  it('hands each trace a list of its own, and asks for the extras only then', () => {
    const scene = under(null)
    const camera = under(scene)
    const marker = under(scene)
    const extra = vi.fn(() => [marker])
    const ears = earsFor(worldOf(scene, camera, null), { extra })
    ears.refresh()
    expect(extra).not.toHaveBeenCalled()
    const first = ears.skip()
    expect(ears.skip()).not.toBe(first)
    expect(first).toEqual([camera, marker])
  })

  it('does not hand the avatar to a listener set on another actor', () => {
    const scene = under(null)
    const other = under(scene)
    const ears = earsFor(worldOf(scene, under(scene), other), {
      actors: new Set([other]),
      avatar: () => under(scene),
    })
    ears.refresh()
    expect(ears.skip()).toEqual([other])
  })

  it('skips the editor’s extras too, and nothing of a destroyed listener node', () => {
    const scene = under(null)
    const camera = under(scene)
    const marker = under(scene)
    const gone = {
      get parent(): Object3D | null {
        throw new Error('destroyed')
      },
      // as: a destroyed node refuses to be read, which is all the walk meets of it
    } as unknown as Object3D
    const ears = earsFor(worldOf(scene, camera, gone), { extra: () => [marker] })
    ears.refresh()
    expect(ears.skip()).toEqual([camera, marker])
  })
})

describe('where the world is heard from', () => {
  /** A node at x under `parent`, as far as `poseInto` reads one. */
  const standing = (x: number, parent: Object3D | null) =>
    // as: the test's node carries only what the walks and `poseInto` read
    ({
      parent,
      updateWorldMatrix: () => undefined,
      getWorldPosition: () => ({ x, y: 0, z: 0 }),
      getWorldQuaternion: () => ({ x: 0, y: 0, z: 0, w: 1 }),
    }) as unknown as Object3D
  const scene = standing(0, null)
  const camera = standing(1, scene)
  // as: the test's world carries only the scene, the camera and the listener read here
  const worldOf = (listenerNode: Object3D | null) =>
    ({ scene, camera, listener: { node: listenerNode } }) as unknown as World
  /** The ears' position after one frame's refresh. */
  const heardAt = (listenerNode: Object3D | null) => {
    const ears = earsFor(worldOf(listenerNode))
    ears.refresh()
    return ears.pose().position[0]
  }

  it('is the listener’s node while it stands in the scene, else the camera', () => {
    expect(heardAt(null)).toBe(1)
    expect(heardAt(standing(5, scene))).toBe(5)
    // A node taken off the scene, or destroyed with its parent gone, is no longer heard from.
    expect(heardAt(standing(5, null))).toBe(1)
  })

  it('is one pose, rewritten at each read', () => {
    const ears = earsFor(worldOf(null))
    expect(ears.pose()).toBe(ears.pose())
  })
})

describe('what the world’s listener asks of the sounds', () => {
  // as: the test's world carries only the listener's and the clock's fields read here
  const worldOf = (listener: object, clock: object) => ({ listener, clock }) as unknown as World

  it('is its pace times the clock’s dilation, its volume and its trace budget', () => {
    const read = hearingFor(
      worldOf(
        { paused: false, timeScale: 0.5, volume: 0.8, occlusionTraces: 4 },
        { timeDilation: 0.5 },
      ),
    )
    expect(read()).toEqual({ pace: 0.25, volume: 0.8, traces: 4 })
    expect(read()).toBe(read())
  })

  it('stands still while the listener is paused', () => {
    const listener = { paused: false, timeScale: 1, volume: 1, occlusionTraces: 8 }
    const read = hearingFor(worldOf(listener, { timeDilation: 1 }))
    expect(read().pace).toBe(1)
    listener.paused = true
    expect(read().pace).toBe(0)
  })

  // A game's Ambient Sounds started while its scene loaded, its world's clock standing: the
  // player heard them a few seconds in as the game began.
  it("stands still while the world's clock is paused", () => {
    const clock = { paused: true, timeDilation: 1 }
    const read = hearingFor(
      worldOf({ paused: false, timeScale: 1, volume: 1, occlusionTraces: 8 }, clock),
    )
    expect(read().pace).toBe(0)
    clock.paused = false
    expect(read().pace).toBe(1)
  })
})
