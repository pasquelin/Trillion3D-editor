import { describe, expect, it } from 'vitest'
import { animationGraphPreset } from '@shared/domain/animationPresets'
import { graphReader } from './animator'
import type { AssetSource } from './build'

const GRAPH = 'Animations/hero.anim.json'

describe('graphReader', () => {
  it('reads a graph again once a read of it failed', async () => {
    let reads = 0
    const assets: AssetSource = {
      url: async path => path,
      read: async () => {
        reads += 1
        if (reads === 1) throw new Error('not written yet')
        return animationGraphPreset('character')
      },
    }
    const read = graphReader(assets)

    await expect(read(GRAPH)).rejects.toThrow('not written yet')
    await expect(read(GRAPH)).resolves.toEqual(animationGraphPreset('character'))
  })
})
