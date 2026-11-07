import type { GuideHandle, World } from 'trillion3d'
import { describe, expect, it } from 'vitest'
import { boxEdges, createGuideSet, ringSegments, skyWithoutFog } from './viewAids'

/** A guide that remembers whether it is shown and removed. */
function fakeGuide() {
  const state = { visible: true, removed: false }
  const handle: GuideHandle = {
    get visible() {
      return state.visible
    },
    setVisible(on) {
      state.visible = on
      return handle
    },
    setTransform: () => handle,
    remove: () => void (state.removed = true),
  }
  return { handle, state }
}

// `as`: the set touches nothing of a world but `invalidate`.
const fakeWorld = () => ({ invalidate: () => undefined }) as unknown as World

describe('a guide set', () => {
  it('redraws only when its key changes, and keeps a hidden set hidden', () => {
    const guides = createGuideSet(fakeWorld())
    const first = fakeGuide()
    let builds = 0
    guides.draw('a', () => (builds++, [first.handle]))
    guides.draw('a', () => (builds++, []))
    expect(builds).toBe(1)

    guides.setVisible(false)
    const second = fakeGuide()
    guides.draw('b', () => [second.handle])
    expect(first.state.removed).toBe(true)
    expect(second.state.visible).toBe(false)

    guides.dispose()
    expect(second.state.removed).toBe(true)
  })
})

describe('a ring', () => {
  it('closes on itself at the centre’s height, or on the ground under it', () => {
    const flat = ringSegments({ x: 1, y: 2, z: 3 }, 2, 4)
    expect(flat).toHaveLength(4 * 6)
    expect(flat.slice(0, 3)).toEqual([3, 2, 3])
    expect(flat.slice(-3).map(value => Math.round(value * 1e6) / 1e6)).toEqual([3, 2, 3])

    const laid = ringSegments({ x: 0, y: 9, z: 0 }, 1, 8, x => x * 10)
    expect(laid[1]).toBe(10)
  })
})

describe('the view aids', () => {
  it('draws a box as its twelve edges, each along one axis', () => {
    const numbers = boxEdges({ x: 0, y: 0, z: 0 }, { x: 1, y: 2, z: 3 })
    const edges = Array.from({ length: numbers.length / 6 }, (_, at) =>
      numbers.slice(at * 6, at * 6 + 6),
    )

    expect(edges).toHaveLength(12)
    for (const [ax, ay, az, bx, by, bz] of edges)
      expect([ax !== bx, ay !== by, az !== bz].filter(Boolean)).toHaveLength(1)
  })

  it('takes the height fog out of the sky and leaves its other parts', () => {
    expect(skyWithoutFog(true)).toEqual({ heightFog: false })
    expect(skyWithoutFog({ clouds: false, heightFog: true })).toEqual({
      clouds: false,
      heightFog: false,
    })
    expect(skyWithoutFog(false)).toBe(false)
  })
})
