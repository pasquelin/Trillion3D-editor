import { afterEach, describe, expect, it, vi } from 'vitest'
import { createSkyboxContent } from '@shared/domain/skybox'
import { endLivePicture, showLivePicture } from '@/stores/livePictures'
import { projectFs, useProjectStore, watchedFileSystem } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { onSkyChange } from './onSkyChange'
import { skyboxDocuments } from './skyboxDocuments'

const SKY = 'Skyboxes/Dusk.gltf'
const OTHER = 'Skyboxes/Noon.gltf'

describe('a sky moving', () => {
  afterEach(() => {
    skyboxDocuments.forget(SKY)
    skyboxDocuments.forget(OTHER)
  })

  it('names the tab that moved, opening, editing and closing, and no other', () => {
    skyboxDocuments.hold(OTHER, createSkyboxContent())
    const listen = vi.fn()
    const stop = onSkyChange(listen)

    skyboxDocuments.hold(SKY, createSkyboxContent())
    expect(listen.mock.calls).toEqual([[SKY]])

    skyboxDocuments.change(SKY, {
      ...createSkyboxContent(),
      environment: { intensity: 2, showBackground: true },
    })
    expect(listen.mock.calls.at(-1)).toEqual([SKY])

    skyboxDocuments.forget(SKY)
    expect(listen.mock.calls.at(-1)).toEqual([SKY])
    expect(listen).not.toHaveBeenCalledWith(OTHER)
    stop()
  })

  it('names a file written or taken away, and hears nothing once stopped', async () => {
    useProjectStore.setState({ fs: watchedFileSystem(memoryFileSystem({})) })
    const listen = vi.fn()
    const stop = onSkyChange(listen)
    await projectFs().write('Images/dusk.png', 'pixels')
    expect(listen).toHaveBeenCalledWith('Images/dusk.png')
    await projectFs().mkdir('Images/Old')
    expect(listen).not.toHaveBeenCalledWith('Images/Old')
    await projectFs().remove('Images')
    expect(listen).toHaveBeenLastCalledWith('Images')

    stop()
    listen.mockClear()
    await projectFs().write('Images/dusk.png', 'again')
    skyboxDocuments.hold(SKY, createSkyboxContent())
    expect(listen).not.toHaveBeenCalled()
  })

  it('names a panorama painted and not saved yet, then back to its file', () => {
    const listen = vi.fn()
    const stop = onSkyChange(listen)

    showLivePicture('Images/dusk.png', new Uint8Array([1, 2, 3]))
    endLivePicture('Images/dusk.png')

    expect(listen.mock.calls).toEqual([['Images/dusk.png'], ['Images/dusk.png']])
    stop()
  })
})
