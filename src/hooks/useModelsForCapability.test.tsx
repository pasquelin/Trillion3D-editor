// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { act, renderHook, waitFor } from '@/testing/library-fixtures'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { aiRoleId } from '@shared/domain/aiRole'
import type { ModelPage, ModelQuery, ModelSummary } from '@shared/domain/model'
import { useModelPages } from './useModelPages'
import { useModelsForCapability } from './useModelsForCapability'

/**
 * Ported from AI Desktop Studio's `useModelsForCapability.test.tsx`, on the in-page service. The
 * cases about the models of this machine stayed behind — the editor has none — and the paging
 * the hook leans on, ADS's query client there, is held to its own word here.
 */
const model = (id: string): ModelSummary => ({
  id,
  name: id,
  family: 'image',
  runsOn: 'scenario',
  capabilities: ['txt2img'],
  tags: [],
})

/** The catalogue walk, held open until a case lets it answer — the network it stands for. */
let releaseCatalogue: (page: ModelPage) => void = () => {}
const accountListeners = new Set<() => void>()

const searchModels = vi.fn(
  (_query: ModelQuery): Promise<ModelPage> =>
    new Promise<ModelPage>(resolve => {
      releaseCatalogue = resolve
    }),
)

vi.mock('@/services/generation', () => ({
  generation: {
    provider: { searchModels: (query: ModelQuery) => searchModels(query) },
    accounts: {
      onActiveChange: (listener: () => void) => {
        accountListeners.add(listener)
        return () => void accountListeners.delete(listener)
      },
    },
  },
}))

const ROLE = aiRoleId('image', 'txt2img')

const walked = (): ModelQuery[] => searchModels.mock.calls.map(([query]) => query)

beforeEach(() => {
  searchModels.mockClear()
  // Module state: without this a case inherits whatever resolver the one before it left behind.
  releaseCatalogue = () => {}
})

describe('the models one employment is served by', () => {
  it('draws the catalogue once its first page lands', async () => {
    const { result } = renderHook(() => useModelsForCapability(ROLE))
    // The walk has to have STARTED, or `releaseCatalogue` is still the no-op it opens on.
    await waitFor(() => expect(walked()).not.toHaveLength(0))

    act(() => releaseCatalogue({ items: [model('flux'), model('sdxl')], cursor: null }))

    await waitFor(() => expect(result.current.items.map(one => one.id)).toEqual(['flux', 'sdxl']))
    expect(result.current.pending).toBe(false)
  })

  // The service narrows by what the role is made of; asking wider would bill pages of models
  // the panel then throws away.
  it('asks for the family and the capability the role names', async () => {
    renderHook(() => useModelsForCapability(ROLE))
    await waitFor(() => expect(walked()).not.toHaveLength(0))

    expect(walked()[0]).toMatchObject({ family: 'image', capabilities: ['txt2img'] })
  })

  // The walk pages a hundred records at a time and stops on MATCHES, so a wide first ask is what
  // multiplied the round trips — the rest arrives behind the paint.
  it('asks its first page small rather than the whole picker', async () => {
    renderHook(() => useModelsForCapability(ROLE))
    await waitFor(() => expect(walked()).not.toHaveLength(0))

    expect(walked()[0]?.limit).toBeLessThan(30)
  })

  // Every page costs a search quota: no role, no listing.
  it('asks nothing while no role is named', async () => {
    const { result } = renderHook(() => useModelsForCapability(null))
    await act(async () => await Promise.resolve())

    expect(walked()).toEqual([])
    expect(result.current.items).toEqual([])
  })
})

describe('the walk under it', () => {
  const pages = (key: string, pulls?: number) =>
    renderHook(() => useModelPages(['test', key], {}, true, pulls))

  // Too little drawn is a panel with nothing to choose from: the next page is asked for on its
  // own, from where the last one stopped.
  it('pulls the next page on its own while too little is drawn', async () => {
    const { result } = pages('pulls')
    await waitFor(() => expect(walked()).toHaveLength(1))

    act(() => releaseCatalogue({ items: [model('a')], cursor: 'scenario|12' }))
    await waitFor(() => expect(walked()).toHaveLength(2))
    act(() => releaseCatalogue({ items: [model('b')], cursor: null }))

    expect(walked()[1]?.cursor).toBe('scenario|12')
    await waitFor(() => expect(result.current.items.map(one => one.id)).toEqual(['a', 'b']))
  })

  // The walk covers the private listing then the public one, and a model can be in both.
  it('draws a model once however many pages carry it', async () => {
    const { result } = pages('repeats')
    await waitFor(() => expect(walked()).toHaveLength(1))

    act(() => releaseCatalogue({ items: [model('a')], cursor: 'scenario|12' }))
    await waitFor(() => expect(walked()).toHaveLength(2))
    act(() => releaseCatalogue({ items: [model('a'), model('b')], cursor: null }))

    await waitFor(() => expect(result.current.items.map(one => one.id)).toEqual(['a', 'b']))
  })

  // A bound, not a policy: past it the list waits rather than walking the whole catalogue.
  it('stops pulling at its ceiling', async () => {
    const { result } = pages('ceiling', 1)
    await waitFor(() => expect(walked()).toHaveLength(1))

    act(() => releaseCatalogue({ items: [model('a')], cursor: 'scenario|12' }))
    await waitFor(() => expect(walked()).toHaveLength(2))
    act(() => releaseCatalogue({ items: [model('b')], cursor: 'scenario|24' }))

    await waitFor(() => expect(result.current.items).toHaveLength(2))
    expect(walked()).toHaveLength(2)
  })

  // A refusal and an end look alike on screen and must not be said alike.
  it('says why when the service refused the listing', async () => {
    const { result } = pages('refused')
    await waitFor(() => expect(walked()).toHaveLength(1))

    act(() => releaseCatalogue({ items: [], cursor: null, refused: 'missing' }))

    await waitFor(() => expect(result.current.refusal).toBe('missing'))
    expect(result.current.pending).toBe(false)
  })

  it('says a service that threw as the code it carries', async () => {
    searchModels.mockRejectedValueOnce(new Error('models.search: invalid-credentials'))
    const { result } = pages('thrown')

    await waitFor(() => expect(result.current.refusal).toBe('invalid-credentials'))
  })

  // What the previous key listed is not the next one's: the walk starts over.
  it('walks again once the account changes', async () => {
    pages('account')
    await waitFor(() => expect(walked()).toHaveLength(1))
    act(() => releaseCatalogue({ items: [model('a')], cursor: null }))

    act(() => {
      for (const listener of accountListeners) listener()
    })

    await waitFor(() => expect(walked()).toHaveLength(2))
  })
})
