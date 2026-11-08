import { afterEach, describe, expect, it } from 'vitest'
import { endLivePicture, showLivePicture } from '@/stores/livePictures'
import { editorAssets } from './projectUrls'

afterEach(() => endLivePicture('Images/Wall.png'))

describe('the URL the engine reads a picture by', () => {
  // Read off the file alone, a picture being painted showed in the scene only once saved.
  it('is the picture as its tab draws it while it is painted and unsaved', async () => {
    showLivePicture('Images/Wall.png', new Uint8Array([137, 80, 78, 71]))

    expect(await editorAssets.url('/Images/Wall.png')).toMatch(/^blob:/)
  })
})
