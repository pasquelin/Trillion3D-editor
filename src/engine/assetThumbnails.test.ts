import { describe, expect, it } from 'vitest'
import { isClearThumbnail } from '@/features/content/thumbnails'
import { SHOT_LOOKS } from './assetThumbnails'

describe('which pictures are shot alone', () => {
  it('says the same in the renderer and in the tile that shows the picture', () => {
    const clearOf = (look: { clear?: boolean }) => look.clear ?? false
    expect(clearOf(SHOT_LOOKS.material)).toBe(isClearThumbnail('Materials/Rust.mtlx'))
    expect(clearOf(SHOT_LOOKS.model)).toBe(
      isClearThumbnail('Models/Hero/native/full/manifest.json'),
    )
    expect(clearOf(SHOT_LOOKS.particleSystem)).toBe(isClearThumbnail('Effects/Fire.particles.json'))
  })
})
