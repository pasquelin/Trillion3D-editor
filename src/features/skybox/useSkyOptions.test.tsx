// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { act, renderHook } from '@/testing/library-fixtures'
import { describe, expect, it } from 'vitest'
import { FILES_BURST_MS } from '@/hooks/useFilesSettled'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { faceFileNames } from '@shared/domain/skybox'
import { useLevelSkyOptions, useSkyFiles } from './useSkyOptions'

const settle = () => act(() => new Promise(resolve => setTimeout(resolve, FILES_BURST_MS + 10)))

/** The six files an export of `name` writes into its folder. */
const exported = (name: string) =>
  faceFileNames(name).map(face => `Skyboxes/${name}/${face.name}.png`)

describe('what a level can hang', () => {
  it('names a sky by its title, a picture and a video by their file', async () => {
    useProjectStore.setState({
      fs: memoryFileSystem({
        'Skyboxes/test-ciel.gltf': '{}',
        'Images/dusk.png': 'pixels',
        'Videos/clouds.mp4': 'frames',
      }),
    })
    const { result } = renderHook(() => useLevelSkyOptions())
    await settle()

    expect(result.current).toEqual([
      { id: 'Skyboxes/test-ciel.gltf', name: 'test-ciel' },
      { id: 'Images/dusk.png', name: 'dusk.png' },
      { id: 'Videos/clouds.mp4', name: 'clouds.mp4' },
    ])
  })
})

describe('the faces an export wrote', () => {
  const pixels = (paths: readonly string[]) => Object.fromEntries(paths.map(path => [path, 'px']))

  it('are no sky to hang, in the level’s list or a sky’s', async () => {
    useProjectStore.setState({
      fs: memoryFileSystem({ ...pixels(exported('Dusk')), 'Images/dusk.png': 'px' }),
    })
    const level = renderHook(() => useLevelSkyOptions())
    const sky = renderHook(() => useSkyFiles())
    await settle()

    expect(level.result.current.map(option => option.id)).toEqual(['Images/dusk.png'])
    expect(sky.result.current.map(option => option.id)).toEqual(['Images/dusk.png'])
  })

  it('leave a lone picture named like a face, and a set missing one', async () => {
    const five = exported('Dawn').slice(1)
    useProjectStore.setState({
      fs: memoryFileSystem({ ...pixels(five), 'Images/peak_Up.png': 'px' }),
    })
    const { result } = renderHook(() => useSkyFiles())
    await settle()

    expect(result.current.map(option => option.id).sort()).toEqual(
      [...five, 'Images/peak_Up.png'].sort(),
    )
  })

  it('keep the one a slot holds, which it would otherwise call missing', async () => {
    const faces = exported('Dusk')
    useProjectStore.setState({ fs: memoryFileSystem(pixels(faces)) })
    const { result } = renderHook(() => useSkyFiles(faces[2]))
    await settle()

    expect(result.current.map(option => option.id)).toEqual([faces[2]])
  })
})
