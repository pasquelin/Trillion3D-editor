import { describe, expect, it, vi } from 'vitest'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { endLivePicture, onPictureLook, showLivePicture } from './livePictures'
import { projectFs, useProjectStore, watchedFileSystem } from './project'

describe('a picture whose look changed', () => {
  // Every write was one: a compile's hundreds of files, a script saved, rebuilt what named them.
  it('is a project picture written or painted, never another file nor a thumbnail', async () => {
    useProjectStore.setState({ fs: watchedFileSystem(memoryFileSystem({})) })
    const listen = vi.fn()
    const stop = onPictureLook(listen)

    await projectFs().write('Scripts/Spin.ts', 'code')
    await projectFs().write('.index/thumbnails/Wall.png', 'small')
    await projectFs().write('Images/Wall.png', 'pixels')
    showLivePicture('Images/Rock.png', new Uint8Array([1]))
    endLivePicture('Images/Rock.png')

    expect(listen.mock.calls).toEqual([
      ['Images/Wall.png', false],
      ['Images/Rock.png', true],
      ['Images/Rock.png', true],
    ])
    stop()
  })
})
