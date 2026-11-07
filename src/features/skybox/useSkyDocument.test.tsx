// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { act, cleanup, renderHook } from '@/testing/library-fixtures'
import { afterEach, describe, expect, it } from 'vitest'
import { createSkyboxContent } from '@shared/domain/skybox'
import { FILES_BURST_MS } from '@/hooks/useFilesSettled'
import { gltfSkyOf } from '@/model/skybox'
import { useProjectStore, watchedFileSystem } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { skyboxDocuments } from './skyboxDocuments'
import { useSkyDocument } from './useSkyDocument'

const SKY = 'Skyboxes/Dusk.gltf'
const content = { ...createSkyboxContent(), source: { path: 'Images/dusk.png' } }
const file = JSON.stringify(
  gltfSkyOf(content, { name: 'Dusk', sourceUri: '../Images/dusk.png', documentId: 'dusk' }),
)

const settled = () =>
  act(async () => {
    await new Promise(resolve => setTimeout(resolve, FILES_BURST_MS + 10))
  })

describe('the sky a panel reads', () => {
  afterEach(() => {
    cleanup()
    skyboxDocuments.forget(SKY)
  })

  it('answers nothing, and throws nothing, for a level naming none', async () => {
    useProjectStore.setState({ fs: memoryFileSystem({ [SKY]: file }) })
    for (const empty of [null, undefined]) {
      const { result, unmount } = renderHook(() => useSkyDocument(empty))
      await settled()
      expect(result.current).toBeNull()
      unmount()
    }
  })

  it('answers nothing for a picture, reading it as no sky', async () => {
    useProjectStore.setState({ fs: memoryFileSystem({ 'Images/dusk.png': 'pixels' }) })
    const { result } = renderHook(() => useSkyDocument('Images/dusk.png'))
    await settled()
    expect(result.current).toBeNull()
  })

  it('reads the file of a sky no tab holds, and holds nothing for it', async () => {
    useProjectStore.setState({ fs: memoryFileSystem({ [SKY]: file }) })
    const { result } = renderHook(() => useSkyDocument(SKY))
    await settled()
    expect(result.current?.source).toEqual({ path: 'Images/dusk.png' })
    expect(skyboxDocuments.entryOf(SKY)).toBeNull()
  })

  it('answers nothing for a file that does not read', async () => {
    useProjectStore.setState({ fs: memoryFileSystem({ [SKY]: 'not json' }) })
    const { result } = renderHook(() => useSkyDocument(SKY))
    await settled()
    expect(result.current).toBeNull()
  })

  it('follows what a tab holds, unsaved', async () => {
    useProjectStore.setState({ fs: memoryFileSystem({ [SKY]: file }) })
    skyboxDocuments.hold(SKY, content)
    const { result } = renderHook(() => useSkyDocument(SKY))
    expect(result.current?.environment.intensity).toBe(1)
    act(() =>
      skyboxDocuments.change(SKY, {
        ...content,
        environment: { intensity: 3, showBackground: true },
      }),
    )
    expect(result.current?.environment.intensity).toBe(3)
  })

  it('answers nothing once the folder holding the sky is taken away', async () => {
    const fs = watchedFileSystem(memoryFileSystem({ [SKY]: file }))
    useProjectStore.setState({ fs })
    const { result } = renderHook(() => useSkyDocument(SKY))
    await settled()
    expect(result.current).not.toBeNull()
    await act(() => fs.remove('Skyboxes'))
    await settled()
    expect(result.current).toBeNull()
  })

  it('stops answering for a path once it no longer names it', async () => {
    useProjectStore.setState({ fs: memoryFileSystem({ [SKY]: file }) })
    const initialProps: { path: string | null } = { path: SKY }
    const { result, rerender } = renderHook(({ path }) => useSkyDocument(path), { initialProps })
    await settled()
    expect(result.current).not.toBeNull()
    rerender({ path: null })
    expect(result.current).toBeNull()
  })
})
