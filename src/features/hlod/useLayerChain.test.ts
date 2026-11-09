// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import '@/testing/setup-fixtures'
import { layerFileOf } from '@/model/hlodLayer'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { renderHook, waitFor } from '@/testing/library-fixtures'
import { hlodLayerDocuments } from './hlodLayerDocuments'
import { useLayerChain } from './useLayerChain'

const NEAR = 'HLOD/Near.hlod.json'
const FAR = 'HLOD/Far.hlod.json'
const file = (builder: string, parent?: string) =>
  JSON.stringify(layerFileOf(parent ? { builder, parent } : { builder }))

beforeEach(() => hlodLayerDocuments.useEntries.setState({ entries: {} }))

describe('a chain of layers as a panel reads it', () => {
  it('reads its layers from their files, nearest first, none of them held yet', async () => {
    useProjectStore.setState({
      fs: memoryFileSystem({ [NEAR]: file('instanced', FAR), [FAR]: file('merge') }),
    })
    const { result } = renderHook(() => useLayerChain(NEAR))

    await waitFor(() => expect(result.current.complete).toBe(true))
    expect(result.current.chain.map(link => link.path)).toEqual([NEAR, FAR])
    expect(result.current.broken).toBe(false)
  })

  it('is broken on a layer that comes back to the chain, or a path no file is named by', async () => {
    useProjectStore.setState({
      fs: memoryFileSystem({ [NEAR]: file('instanced', FAR), [FAR]: file('merge', NEAR) }),
    })
    const loop = renderHook(() => useLayerChain(NEAR))
    await waitFor(() => expect(loop.result.current.broken).toBe(true))
    expect(loop.result.current.chain.map(link => link.path)).toEqual([NEAR, FAR])

    const handWritten = renderHook(() => useLayerChain(`./${NEAR}`))
    expect(handWritten.result.current).toMatchObject({ chain: [], broken: true })
    const outside = renderHook(() => useLayerChain(`../${NEAR}`))
    expect(outside.result.current).toMatchObject({ chain: [], broken: true })
  })

  it('is broken on a parent that is no layer file, as the actions refuse it', async () => {
    const odd = 'HLOD/Odd.hlod.json'
    useProjectStore.setState({ fs: memoryFileSystem({ [odd]: file('merge', 'Data/far.json') }) })
    const { result } = renderHook(() => useLayerChain(odd))

    await waitFor(() => expect(result.current.broken).toBe(true))
    expect(result.current.chain.map(link => link.path)).toEqual([odd])
  })

  it('reads a layer that did not read again in another project, where it may', async () => {
    useProjectStore.setState({ fs: memoryFileSystem({ [NEAR]: '{' }) })
    const { result } = renderHook(() => useLayerChain(NEAR))
    await waitFor(() => expect(result.current.broken).toBe(true))

    // Another project open: what was held goes (`startDocumentKinds`), and the files change.
    hlodLayerDocuments.useEntries.setState({ entries: {} })
    useProjectStore.setState({ fs: memoryFileSystem({ [NEAR]: file('merge') }) })
    await waitFor(() => expect(result.current.complete).toBe(true))
    expect(result.current.broken).toBe(false)
  })
})
