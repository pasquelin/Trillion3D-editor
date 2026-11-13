import type { World } from 'trillion3d'
import { describe, expect, it } from 'vitest'
import { closeViewport } from './viewportClose'

describe('a viewport closed', () => {
  // Left on, a post-process material file's wearer outlived the world, and was built again against
  // it on every later edit of the file; a mesh's, its node never destroyed, too; a sequence's
  // previewed spawnable stayed in a world that was gone, a model landing on it later.
  it('lets go of its post, its previews, its level and its sky, then of its world', () => {
    const order: string[] = []
    const said = (part: string) => () => void order.push(part)
    // `as`: what `disposeWorld` reaches of a world whose lights read nothing.
    const world = { dispose: said('world'), scene: {} } as unknown as World

    closeViewport(
      {
        post: { undo: said('post') },
        standIns: { clear: said('previews') },
        levelSync: { clear: said('level') },
        levelSky: { dispose: said('sky') },
      },
      world,
    )

    expect(order).toEqual(['post', 'previews', 'level', 'sky', 'world'])
  })

  it('lets go of its sky and its world even when a part refuses, then says what refused', () => {
    const order: string[] = []
    const said = (part: string) => () => void order.push(part)
    // `as`: what `disposeWorld` reaches of a world whose lights read nothing.
    const world = { dispose: said('world'), scene: {} } as unknown as World
    const refused = () => {
      throw new Error('level refused')
    }

    expect(() =>
      closeViewport(
        {
          post: { undo: said('post') },
          standIns: { clear: said('previews') },
          levelSync: { clear: refused },
          levelSky: { dispose: said('sky') },
        },
        world,
      ),
    ).toThrow('level refused')
    expect(order).toEqual(['post', 'previews', 'sky', 'world'])
  })
})
