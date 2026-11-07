// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { render, screen, waitFor } from '@/testing/library-fixtures'
import userEvent from '@/testing/userEvent-fixtures'
import { describe, expect, it, vi } from 'vitest'
import type { Page } from './usePages'
import { usePages } from './usePages'

vi.mock('@/services/generation', () => ({
  generation: { accounts: { onActiveChange: () => () => undefined } },
}))

type Row = { id: string }

function Listing({
  read,
  asked = 'listing',
}: {
  read: (from: { cursor?: string }) => Promise<Page<Row>>
  asked?: string
}) {
  const { items, exhausted, pending, refusal, more, retry } = usePages([asked], read)
  return (
    <>
      <span data-testid="ids">{items.map(item => item.id).join(',')}</span>
      <span data-testid="state">{pending ? 'pending' : exhausted ? 'exhausted' : 'open'}</span>
      <span data-testid="refusal">{refusal}</span>
      <button type="button" onClick={more}>
        more
      </button>
      <button type="button" onClick={retry}>
        retry
      </button>
    </>
  )
}

const clickMore = () => userEvent.click(screen.getByRole('button', { name: 'more' }))

describe('a listing read page by page', () => {
  it('appends the next page to the ones already read', async () => {
    const read = ({ cursor }: { cursor?: string }) =>
      Promise.resolve(
        cursor
          ? { items: [{ id: 'c' }], cursor: null }
          : { items: [{ id: 'a' }, { id: 'b' }], cursor: 'o:2' },
      )
    render(<Listing read={read} />)
    await screen.findByText('a,b')
    await clickMore()
    expect(await screen.findByText('a,b,c')).toBeInTheDocument()
  })

  it('shows an item once, however many pages repeat it', async () => {
    const read = ({ cursor }: { cursor?: string }) =>
      Promise.resolve(
        cursor
          ? { items: [{ id: 'b' }, { id: 'c' }], cursor: null }
          : { items: [{ id: 'a' }, { id: 'b' }], cursor: 'o:2' },
      )
    render(<Listing read={read} />)
    await screen.findByText('a,b')
    await clickMore()
    expect(await screen.findByText('a,b,c')).toBeInTheDocument()
  })

  it('is at its end when the cursor stops advancing', async () => {
    const read = vi.fn(() => Promise.resolve({ items: [{ id: 'a' }], cursor: 'o:10000' }))
    render(<Listing read={read} />)
    await screen.findByText('a')
    await clickMore()
    await screen.findByText('exhausted')
    // The first page, then the one that came back on the same cursor. Never a third.
    expect(read).toHaveBeenCalledTimes(2)
  })

  it('is at its end after a run of pages bringing nothing new', async () => {
    let offset = 0
    const read = vi.fn(() => {
      offset += 1
      return Promise.resolve({ items: [{ id: 'a' }], cursor: `o:${offset}` })
    })
    render(<Listing read={read} />)
    await screen.findByText('a')
    for (let click = 0; click < 5; click += 1) await clickMore()
    expect(await screen.findByText('exhausted')).toBeInTheDocument()
    expect(read.mock.calls.length).toBeLessThanOrEqual(5)
  })

  it('goes on past pages a filter of this side emptied, while the source answers new rows', async () => {
    let offset = 0
    const read = vi.fn(() => {
      offset += 1
      // Every page answers rows never read, and the filter keeps none of them.
      return Promise.resolve({ items: [], seen: [`raw${offset}`], cursor: `o:${offset}` })
    })
    render(<Listing read={read} />)
    await screen.findByText('open')
    // Past the three barren pages a listing of rows read before would stop at.
    for (let asked = 2; asked <= 6; asked += 1) {
      await clickMore()
      await waitFor(() => expect(read).toHaveBeenCalledTimes(asked))
    }
    expect(screen.getByTestId('state')).toHaveTextContent('open')
  })

  it('is at its end as soon as a page comes back without a cursor', async () => {
    render(<Listing read={() => Promise.resolve({ items: [{ id: 'a' }], cursor: null })} />)
    expect(await screen.findByText('exhausted')).toBeInTheDocument()
  })

  it('says it is still waiting on its first page', () => {
    render(<Listing read={() => new Promise(() => {})} />)
    expect(screen.getByTestId('state')).toHaveTextContent('pending')
  })

  it('asks for one page at a time, whatever the scroll does', async () => {
    let answer: (page: Page<Row>) => void = () => undefined
    const read = vi
      .fn<(from: { cursor?: string }) => Promise<Page<Row>>>()
      .mockResolvedValueOnce({ items: [{ id: 'a' }], cursor: 'next' })
      .mockImplementation(() => new Promise(resolve => (answer = resolve)))
    render(<Listing read={read} />)
    await screen.findByText('a')
    await clickMore()
    await clickMore()
    expect(read).toHaveBeenCalledTimes(2)
    answer({ items: [], cursor: null })
  })

  it('asks a page once, however often it is asked for before the answer', async () => {
    const read = vi
      .fn<(from: { cursor?: string }) => Promise<Page<Row>>>()
      .mockResolvedValueOnce({ items: [{ id: 'a' }], cursor: 'next' })
      .mockImplementation(() => new Promise(() => {}))
    function Twice() {
      const { items, more } = usePages(['twice'], read)
      return (
        <button
          type="button"
          onClick={() => {
            more()
            more()
          }}
        >
          {items.length}
        </button>
      )
    }
    render(<Twice />)
    await userEvent.click(await screen.findByRole('button', { name: '1' }))
    expect(read).toHaveBeenCalledTimes(2)
  })

  it('reads from nothing when the question changes, and ignores the late answer', async () => {
    let late: (page: Page<Row>) => void = () => undefined
    const first = () => new Promise<Page<Row>>(resolve => (late = resolve))
    const second = () => Promise.resolve({ items: [{ id: 'b' }], cursor: null })
    const { rerender } = render(<Listing read={first} asked="one" />)
    rerender(<Listing read={second} asked="two" />)
    await screen.findByText('b')
    late({ items: [{ id: 'old' }], cursor: null })
    await Promise.resolve()
    expect(screen.getByTestId('ids')).toHaveTextContent('b')
  })

  it('says a page that refuses and offers nothing, and reads again on a retry', async () => {
    const read = vi
      .fn<(from: { cursor?: string }) => Promise<Page<Row>>>()
      .mockResolvedValueOnce({ items: [], cursor: null, refused: 'invalid-credentials' })
      .mockResolvedValueOnce({ items: [{ id: 'a' }], cursor: null })
    render(<Listing read={read} />)
    expect(await screen.findByText('invalid-credentials')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'retry' }))
    expect(await screen.findByText('a')).toBeInTheDocument()
    expect(screen.getByTestId('refusal')).toHaveTextContent('')
  })

  it('says a source that threw, as the code it carries', async () => {
    render(<Listing read={() => Promise.reject(new Error('network'))} />)
    expect(await screen.findByText('network')).toBeInTheDocument()
  })

  it('reads the code of a refusal an action passed on', async () => {
    const read = () => Promise.reject(new Error('cloud.browseAccountLibrary: invalid-credentials'))
    render(<Listing read={read} />)
    expect(await screen.findByText('invalid-credentials')).toBeInTheDocument()
  })
})
