// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { act, renderHook, waitFor } from '@/testing/library-fixtures'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ModelDescriptor } from '@shared/domain/model'
import { useDescriptor } from './useDescriptor'

/**
 * AI Desktop Studio reads a descriptor through its query client and has no suite of its own for
 * it; the editor's plain-state hook is held here to the four fields the generator reads.
 */
const descriptor = (id: string): ModelDescriptor => ({
  id,
  name: id,
  family: 'image',
  runsOn: 'scenario',
  capabilities: ['txt2img'],
  tags: [],
  fields: [],
})

/** Each describe, held open until a case answers it — the network it stands for. */
const answers = new Map<
  string,
  { resolve: (value: ModelDescriptor) => void; reject: (error: Error) => void }
>()

const describeModel = vi.fn(
  (modelId: string): Promise<ModelDescriptor> =>
    new Promise((resolve, reject) => answers.set(modelId, { resolve, reject })),
)

vi.mock('@/services/generation', () => ({
  generation: {
    provider: { describeModel: (modelId: string) => describeModel(modelId) },
    accounts: { onActiveChange: () => () => undefined },
  },
}))

beforeEach(() => {
  describeModel.mockClear()
  answers.clear()
})

describe('the model a form is drawn from', () => {
  // A form drawn for no model is a panel that cannot say why it is empty: the generator reads
  // `pending` together with the model id, as ADS's disabled query has it.
  it('asks nothing and stays pending while no model is chosen', () => {
    const { result } = renderHook(() => useDescriptor(null))

    expect(describeModel).not.toHaveBeenCalled()
    expect(result.current).toEqual({
      data: undefined,
      isPending: true,
      isError: false,
      error: null,
    })
  })

  it('hands over the descriptor once the service answered', async () => {
    const { result } = renderHook(() => useDescriptor('flux'))

    await act(async () => answers.get('flux')?.resolve(descriptor('flux')))

    await waitFor(() => expect(result.current.data?.id).toBe('flux'))
    expect(result.current.isPending).toBe(false)
  })

  it('says why when the service refused', async () => {
    const { result } = renderHook(() => useDescriptor('flux'))

    await act(async () => answers.get('flux')?.reject(new Error('forbidden')))

    await waitFor(() => expect(result.current.isError).toBe(true))
    expect(result.current.error?.message).toBe('forbidden')
  })

  // 🛑 An answer for the model just left must never draw its form under the next one's name.
  it('never shows a late answer for the model it no longer asks about', async () => {
    const { result, rerender } = renderHook((id: string) => useDescriptor(id), {
      initialProps: 'flux',
    })

    rerender('sdxl')
    await act(async () => answers.get('flux')?.resolve(descriptor('flux')))

    expect(result.current.data).toBeUndefined()
    expect(result.current.isPending).toBe(true)
  })
})
