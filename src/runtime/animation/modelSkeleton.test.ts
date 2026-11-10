import { describe, expect, it } from 'vitest'
import type { Object3D } from 'trillion3d'
import { restoreRest, skeletonOf, type LoadedModelLike } from './modelClips'

/** A node a clip may have moved: where it stands, written by `restoreRest`. */
const node = (name: string) => {
  const at = { t: [9, 9, 9], q: [0, 0, 0, 1], s: [2, 2, 2] }
  return {
    name,
    at,
    position: { set: (...v: number[]) => void (at.t = v) },
    quaternion: { set: (...v: number[]) => void (at.q = v) },
    scale: { set: (...v: number[]) => void (at.s = v) },
  }
}

/** A compiled model of two bones, the hip's node built because a clip looked it up. */
function compiled() {
  const hip = node('Hip')
  const model = {
    animations: [],
    children: [],
    skeleton: {
      bones: [
        {
          index: 0,
          name: 'Root',
          parent: -1,
          position: [0, 0, 0],
          quaternion: [0, 0, 0, 1],
          scale: [1, 1, 1],
        },
        {
          index: 1,
          name: 'Hip',
          parent: 0,
          position: [0, 1, 0],
          quaternion: [0, 0.6, 0, 0.8],
          scale: [1, 1, 1],
        },
      ],
    },
    traverse: (visit: (one: unknown) => void) => {
      visit(model)
      visit(hip)
    },
  }
  // A fake of what the engine hands: only what the skeleton readers touch.
  return { model: model as unknown as LoadedModelLike & Object3D, hip }
}

describe('a compiled model’s skeleton', () => {
  it('is the engine’s, by rank, as its file was read', () => {
    const { model } = compiled()
    expect(skeletonOf(model)).toEqual([
      { name: 'Root', parent: -1, t: [0, 0, 0], q: [0, 0, 0, 1], s: [1, 1, 1] },
      { name: 'Hip', parent: 0, t: [0, 1, 0], q: [0, 0.6, 0, 0.8], s: [1, 1, 1] },
    ])
  })

  it('keeps each bone under its parent when a node a cell places is left out', () => {
    const rest = { position: [0, 0, 0], quaternion: [0, 0, 0, 1], scale: [1, 1, 1] }
    const model = {
      animations: [],
      children: [],
      skeleton: {
        bones: [
          { index: 0, name: 'Root', parent: -1, ...rest },
          { index: 2, name: 'Hip', parent: 0, ...rest },
          { index: 3, name: 'Hand', parent: 2, ...rest },
        ],
      },
    }
    // A fake of what the engine hands: only what the skeleton reader touches.
    const bones = skeletonOf(model as unknown as LoadedModelLike)
    expect(bones.map(bone => bone.parent)).toEqual([-1, 0, 1])
  })

  it('puts the nodes a clip moved back at rest, by name', () => {
    const { model, hip } = compiled()
    restoreRest(model)
    expect(hip.at).toEqual({ t: [0, 1, 0], q: [0, 0.6, 0, 0.8], s: [1, 1, 1] })
  })
})
