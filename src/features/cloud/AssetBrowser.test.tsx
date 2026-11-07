// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { act, fireEvent, render, screen, waitFor } from '@/testing/library-fixtures'
import userEvent from '@/testing/userEvent-fixtures'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { CloudAsset, CloudPage, CloudQuery } from '@shared/domain/cloudAsset'
import { useContentStore } from '@/features/content/contentStore'
import { i18n } from '@/i18n/i18n'
import { useAccounts } from '@/stores/accounts'
import { useLogStore } from '@/stores/editor'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { rememberRemoteAssets } from '@/project/remoteAssets'
import { DEFAULT_COLLECTION_STATE } from '@/helpers/collectionState'
import { AssetBrowser } from './AssetBrowser'
import { LibraryBar } from './LibraryBar'
import { markMoving, setPicked, unmarkMoving, useCloud } from './cloudStore'

const {
  browse,
  runAction,
  act: actAction,
} = vi.hoisted(() => ({
  browse: vi.fn(),
  runAction: vi.fn(),
  act: vi.fn(),
}))

vi.mock('@/services/generation', () => ({
  generation: {
    library: { browse },
    accounts: { onActiveChange: () => () => undefined },
  },
}))

vi.mock('@/core/actions/registry', async importOriginal => ({
  ...(await importOriginal<typeof import('@/core/actions/registry')>()),
  act: actAction,
  runAction,
}))

function asset(id: string, over: Partial<CloudAsset> = {}): CloudAsset {
  return {
    id,
    name: `the ${id}`,
    type: 'image',
    remoteType: 'txt2img',
    ownerId: '',
    createdAt: '2026-08-06T10:00:00.000Z',
    updatedAt: '2026-08-06T10:00:00.000Z',
    privacy: 'private',
    tags: [],
    collectionIds: [],
    thumbnailUrl: `https://cdn.example/thumbnails/${id}`,
    ...over,
  }
}

const page = (assets: readonly CloudAsset[], over: Partial<CloudPage> = {}): CloudPage => ({
  assets,
  cursor: null,
  ...over,
})

const withKey = () =>
  useAccounts.setState({
    accounts: [{ id: 'a', name: 'Studio', providerId: 'scenario', active: true }],
  })

beforeEach(() => {
  browse.mockReset()
  runAction.mockReset()
  pulled({ path: 'Images/a.png' })
  useLogStore.setState({ unread: [] })
  actAction.mockReset()
  useCloud.setState({ moving: [], picked: [], shown: 0 })
  useContentStore.setState({ library: DEFAULT_COLLECTION_STATE, browsedSource: 'mine' })
  useProjectStore.setState({ fs: memoryFileSystem({}), roles: {} })
  withKey()
})

/** What `cloud.pull` answers next, and every other action. */
const pulled = (...outcomes: { path: string; alreadyHere?: boolean }[]) =>
  runAction.mockResolvedValue({
    ok: true,
    data: { outcomes: outcomes.map(one => ({ assetId: 'any', ok: true, ...one })) },
  })

describe('the library, before anything is asked', () => {
  it('shows the blocker the generator shows when no key is held, and asks nothing', () => {
    useAccounts.setState({ accounts: [] })
    render(<AssetBrowser />)

    expect(screen.getByText(i18n.t('assets.noKey'))).toBeInTheDocument()
    expect(screen.getByRole('button', { name: i18n.t('auth.configure') })).toBeInTheDocument()
    expect(browse).not.toHaveBeenCalled()
  })

  it('says it is reading, not that the library is empty', () => {
    browse.mockReturnValue(new Promise(() => {}))
    render(<AssetBrowser />)

    expect(screen.getByText(i18n.t('collection.loading'))).toBeInTheDocument()
    expect(screen.queryByText(i18n.t('assets.noneRemote'))).toBeNull()
  })
})

describe('the library, answered', () => {
  it('says an empty library in ADS’s words', async () => {
    browse.mockResolvedValue(page([]))
    render(<AssetBrowser />)

    expect(await screen.findByText(i18n.t('assets.noneRemote'))).toBeInTheDocument()
  })

  it('tells a filter that found nothing from a library with nothing', async () => {
    browse.mockResolvedValue(page([]))
    useContentStore.setState({
      library: { ...DEFAULT_COLLECTION_STATE, selections: { type: ['mesh'] } },
    })
    render(<AssetBrowser />)

    expect(await screen.findByText(i18n.t('collection.noMatch'))).toBeInTheDocument()
  })

  it('draws a tile with its thumbnail and says it is not on this disk', async () => {
    browse.mockResolvedValue(page([asset('a')]))
    const { container } = render(<AssetBrowser />)

    expect(await screen.findByText('the a')).toBeInTheDocument()
    expect(
      screen.getByRole('img', { name: i18n.t('assets.badge.remote-only') }),
    ).toBeInTheDocument()
    expect(screen.getByRole('img', { name: i18n.t('assetTypes.image') })).toBeInTheDocument()
    expect(container.querySelector('img')?.getAttribute('src')).toContain('/thumbnails/a')
  })

  it('counts what it shows for the browser’s foot', async () => {
    browse.mockResolvedValue(page([asset('a'), asset('b')]))
    render(<AssetBrowser />)

    await screen.findByText('the a')
    expect(useCloud.getState().shown).toBe(2)
  })

  it('marks what the project already holds, and offers to show it', async () => {
    const fs = memoryFileSystem({ 'Images/a.png': new Uint8Array([1]) })
    useProjectStore.setState({ fs })
    await rememberRemoteAssets(fs, [{ assetId: 'a', path: 'Images/a.png' }])
    browse.mockResolvedValue(page([asset('a')]))
    render(<AssetBrowser />)

    expect(
      await screen.findByRole('img', { name: i18n.t('assets.badge.synced') }),
    ).toBeInTheDocument()

    fireEvent.contextMenu(screen.getByText('the a'))
    const reveal = await screen.findByRole('menuitem', { name: i18n.t('content.menu.reveal') })
    await userEvent.click(reveal)
    expect(actAction).toHaveBeenCalledWith('files.reveal', { path: 'Images/a.png' })
  })
})

describe('a refusal', () => {
  it('says ADS’s sentence and why, and offers the retry and the keys', async () => {
    browse.mockResolvedValue(page([], { refused: 'invalid-credentials' }))
    render(<AssetBrowser />)

    expect(
      await screen.findByText(
        `${i18n.t('assets.libraryRefused')} ${i18n.t('errors.invalidCredentials')}`,
      ),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: i18n.t('actions.retry') })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: i18n.t('auth.configure') })).toBeInTheDocument()
  })

  it('offers only the retry for what the keys cannot settle', async () => {
    browse.mockResolvedValue(page([], { refused: 'rate-limited' }))
    render(<AssetBrowser />)

    // Not the shared « a retry is under way »: the library's retries are spent by then.
    // The page's text is read with its spaces collapsed, the bundle's no-break one included.
    const sentence = `${i18n.t('assets.libraryRefused')} ${i18n.t('errors.rateLimited')}`
    expect(await screen.findByText(sentence.replace(/\s+/g, ' '))).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: i18n.t('auth.configure') })).toBeNull()
  })

  it('reads again on the retry', async () => {
    browse
      .mockResolvedValueOnce(page([], { refused: 'server' }))
      .mockResolvedValue(page([asset('a')]))
    render(<AssetBrowser />)

    await userEvent.click(await screen.findByRole('button', { name: i18n.t('actions.retry') }))

    expect(await screen.findByText('the a')).toBeInTheDocument()
  })
})

describe('asking the library', () => {
  it('asks by word and by type, and the bar’s gestures go through content.view', async () => {
    browse.mockResolvedValue(page([asset('a')]))
    useContentStore.setState({
      library: { ...DEFAULT_COLLECTION_STATE, search: 'moss', selections: { type: ['mesh'] } },
    })
    render(<AssetBrowser />)

    await waitFor(() => {
      const asked: CloudQuery | undefined = browse.mock.lastCall?.[0]
      expect(asked).toMatchObject({ text: 'moss', types: ['mesh'] })
    })
  })

  it('explains its view buttons in their bubbles, rather than repeating their names', () => {
    render(<LibraryBar />)

    const bubbleOf = (name: string) =>
      screen.getByRole('button', { name }).getAttribute('data-tooltip-content')

    expect(bubbleOf(i18n.t('collection.gridView'))).toContain(i18n.t('content.gridViewHint'))
    expect(bubbleOf(i18n.t('collection.listView'))).toContain(i18n.t('content.listViewHint'))
  })

  it('offers each kind in the bar, under ADS’s words', () => {
    render(<LibraryBar />)

    const select = screen.getByRole('combobox', { name: i18n.t('assets.type') })
    expect(select).toBeInTheDocument()
    expect(screen.getByRole('option', { name: i18n.t('assetTypes.mesh') })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: i18n.t('assetTypes.skybox') })).toBeInTheDocument()
  })

  it('keeps asking while too little is drawn, up to its ceiling', async () => {
    browse.mockResolvedValue(page([], { cursor: 'next' }))
    render(<AssetBrowser />)

    await waitFor(() => expect(browse.mock.calls.length).toBeGreaterThanOrEqual(2))
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 20))
    })
    expect(browse.mock.calls.length).toBeLessThanOrEqual(4)
  })

  it('reads a list row too, whose detail holds the prompt', async () => {
    browse.mockResolvedValue(
      page([
        asset('a', {
          generation: { modelId: 'model_flux', modelLabel: 'model_flux', prompt: 'mossy boulder' },
        }),
      ]),
    )
    useContentStore.setState({ library: { ...DEFAULT_COLLECTION_STATE, view: 'list' } })
    render(<AssetBrowser />)

    await screen.findByText('the a')
    expect(screen.queryByText('mossy boulder')).toBeNull()
  })
})

describe('the bar’s download button', () => {
  it('is greyed while nothing is picked, its bubble saying what to do', () => {
    render(<LibraryBar />)

    const button = screen.getByRole('button', { name: i18n.t('assets.fetch') })
    expect(button).toHaveAttribute('aria-disabled', 'true')
    expect(button.getAttribute('data-tooltip-content')).toContain(i18n.t('assets.fetchNoneHint'))
    fireEvent.click(button)
    expect(actAction).not.toHaveBeenCalled()
  })

  it('downloads what is picked, through cloud.pull, and says where it goes', async () => {
    useCloud.setState({ picked: ['a', 'b'] })
    render(<LibraryBar />)

    const button = screen.getByRole('button', {
      name: i18n.t('assets.fetchAction', { count: 2 }),
    })
    expect(button.getAttribute('data-tooltip-content')).toContain(i18n.t('assets.fetchBarHint'))
    await userEvent.click(button)

    expect(runAction).toHaveBeenCalledWith('cloud.pull', { remoteAssetIds: ['a', 'b'] }, 'ui')
  })

  it('says where they went once they are in, and shows them on a press', async () => {
    useCloud.setState({ picked: ['a', 'b', 'c'] })
    pulled(
      { path: 'Materials/a.png' },
      { path: 'Materials/b.png' },
      { path: 'Images/c.png', alreadyHere: true },
    )
    render(<LibraryBar />)

    await userEvent.click(
      screen.getByRole('button', { name: i18n.t('assets.fetchAction', { count: 3 }) }),
    )

    await waitFor(() => expect(useLogStore.getState().unread).toHaveLength(2))
    expect(useLogStore.getState().unread.map(({ text, reveal }) => ({ text, reveal }))).toEqual([
      { text: i18n.t('assets.heldIn', { folder: 'Images' }), reveal: 'Images/c.png' },
      {
        text: i18n.t('jobs.filed', { count: 2, path: 'Materials/a.png' }),
        reveal: 'Materials/a.png',
      },
    ])
  })
})

describe('a list with nothing to show yet', () => {
  /** A page of the account that the `image` filter of this side keeps nothing of. */
  const barren = (at: number): CloudPage => ({
    assets: [],
    cursor: `next-${at}`,
    seen: [`seen-${at}`],
  })

  it('offers to read on rather than saying nothing matches, while pages remain', async () => {
    browse.mockImplementation(async () => barren(browse.mock.calls.length))
    render(<AssetBrowser />)

    const button = await screen.findByRole('button', { name: i18n.t('assets.readOn') })

    expect(screen.getByText(i18n.t('assets.nothingYet'))).toBeInTheDocument()
    expect(screen.queryByText(i18n.t('collection.noMatch'))).toBeNull()
    // The first page and the three pulls it is worth: the button comes once they are spent.
    expect(browse).toHaveBeenCalledTimes(4)
    const asked = browse.mock.calls.length

    await userEvent.click(button)

    await waitFor(() => expect(browse.mock.calls.length).toBeGreaterThan(asked + 1))
  })

  describe('under a short list', () => {
    const readOn = () => ({ name: i18n.t('assets.readOn') })
    /** A first page of `tiles`, then pages the `image` filter of this side keeps nothing of. */
    const shortThenBarren = (tiles: readonly CloudAsset[]) => async () =>
      browse.mock.calls.length === 1
        ? page(tiles, { cursor: 'next-1' })
        : barren(browse.mock.calls.length)

    it('offers to read on once its pulls are spent, without scrolling', async () => {
      browse.mockImplementation(shortThenBarren([asset('a'), asset('b')]))
      render(<AssetBrowser />)

      const button = await screen.findByRole('button', readOn())

      expect(screen.getByText('the a')).toBeInTheDocument()
      expect(browse).toHaveBeenCalledTimes(4)

      await userEvent.click(button)

      await waitFor(() => expect(browse.mock.calls.length).toBeGreaterThan(5))
    })

    it('asks no more pages on its own past those pulls', async () => {
      browse.mockImplementation(async () => {
        const at = browse.mock.calls.length
        return page([asset(`tile-${at}`)], { cursor: `next-${at}` })
      })
      render(<AssetBrowser />)

      await screen.findByRole('button', readOn())

      expect(browse).toHaveBeenCalledTimes(4)
    })

    it('offers nothing once the last page has answered', async () => {
      browse.mockResolvedValue(page([asset('a')]))
      render(<AssetBrowser />)

      await screen.findByText('the a')

      expect(screen.queryByRole('button', readOn())).toBeNull()
    })

    it('offers nothing where the list is long enough to scroll for more', async () => {
      const tiles = Array.from({ length: 30 }, (_, at) => asset(`tile-${at}`))
      browse.mockResolvedValue(page(tiles, { cursor: 'next-1' }))
      render(<AssetBrowser />)

      await screen.findByText('the tile-0')

      expect(screen.queryByRole('button', readOn())).toBeNull()
    })
  })

  it('says it is empty once the last page has answered', async () => {
    browse.mockResolvedValue(page([]))
    render(<AssetBrowser />)

    expect(await screen.findByText(i18n.t('assets.noneRemote'))).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: i18n.t('assets.readOn') })).toBeNull()
  })
})

describe('a tile on its way', () => {
  it('stays marked while the same asset is still asked by a second transfer', () => {
    markMoving(['a', 'b'])
    markMoving(['b'])

    unmarkMoving(['a', 'b'], 0)
    expect(useCloud.getState().moving).toEqual(['b'])

    unmarkMoving(['b'], 0)
    expect(useCloud.getState().moving).toEqual([])
  })
})

describe('what is picked', () => {
  it('goes when the question changes: a range addresses the list it was picked in', async () => {
    browse.mockResolvedValue(page([asset('a'), asset('b')]))
    render(<AssetBrowser />)
    await screen.findByText('the a')
    act(() => setPicked(['a', 'b']))

    act(() =>
      useContentStore.setState({
        library: { ...DEFAULT_COLLECTION_STATE, search: 'stone' },
      }),
    )

    await waitFor(() => expect(useCloud.getState().picked).toEqual([]))
  })

  it('takes the menu raised on them away too', async () => {
    browse.mockResolvedValue(page([asset('a')]))
    render(<AssetBrowser />)
    fireEvent.contextMenu(await screen.findByText('the a'))
    const download = { name: i18n.t('assets.fetchAction', { count: 1 }) }
    await screen.findByRole('menuitem', download)

    act(() =>
      useContentStore.setState({
        library: { ...DEFAULT_COLLECTION_STATE, search: 'stone' },
      }),
    )

    await waitFor(() => expect(screen.queryByRole('menuitem', download)).toBeNull())
  })
})

describe('bringing an asset in', () => {
  it('comes down through the action on a double-click, then opens', async () => {
    browse.mockResolvedValue(page([asset('a')]))
    pulled({ path: 'Images/a.png' })
    render(<AssetBrowser />)

    await userEvent.dblClick(await screen.findByText('the a'))

    await waitFor(() =>
      expect(runAction.mock.calls.map(call => call[0])).toEqual(['cloud.pull', 'files.open']),
    )
    expect(runAction).toHaveBeenCalledWith('cloud.pull', { remoteAssetIds: ['a'] }, 'ui')
    expect(runAction.mock.calls[1]?.[1]).toEqual({ path: 'Images/a.png' })
    expect(useLogStore.getState().unread).toEqual([])
  })

  it('opens nothing when it could not come down', async () => {
    browse.mockResolvedValue(page([asset('a')]))
    runAction.mockResolvedValue({ ok: true, data: { outcomes: [{ ok: false, error: 'stopped' }] } })
    render(<AssetBrowser />)

    await userEvent.dblClick(await screen.findByText('the a'))

    await waitFor(() => expect(runAction).toHaveBeenCalledTimes(1))
    expect(runAction.mock.calls[0]?.[0]).toBe('cloud.pull')
  })

  it('offers « Télécharger N assets » for a picked range on the right-click', async () => {
    browse.mockResolvedValue(page([asset('a'), asset('b')]))
    useCloud.setState({ picked: ['a', 'b'] })
    render(<AssetBrowser />)

    fireEvent.contextMenu(await screen.findByText('the a'))
    await userEvent.click(
      await screen.findByRole('menuitem', { name: i18n.t('assets.fetchAction', { count: 2 }) }),
    )

    expect(runAction).toHaveBeenCalledWith('cloud.pull', { remoteAssetIds: ['a', 'b'] }, 'ui')
  })

  it('acts on the tile alone when it is not in the picked range', async () => {
    browse.mockResolvedValue(page([asset('a'), asset('b')]))
    useCloud.setState({ picked: ['a'] })
    render(<AssetBrowser />)

    fireEvent.contextMenu(await screen.findByText('the b'))
    await userEvent.click(
      await screen.findByRole('menuitem', { name: i18n.t('assets.fetchAction', { count: 1 }) }),
    )

    expect(runAction).toHaveBeenCalledWith('cloud.pull', { remoteAssetIds: ['b'] }, 'ui')
  })

  it('is picked up as a file of its kind, its download left to the drop', async () => {
    browse.mockResolvedValue(page([asset('a', { type: 'mesh' }), asset('b', { type: 'skybox' })]))
    render(<AssetBrowser />)
    const carried = (name: string) => {
      const data = new Map<string, string>()
      const dataTransfer = {
        setData: (type: string, value: string) => void data.set(type, value),
        effectAllowed: 'all',
      }
      fireEvent.dragStart(screen.getByText(name), { dataTransfer })
      return { data, dataTransfer }
    }

    await screen.findByText('the a')
    const mesh = carried('the a')
    expect([...mesh.data.keys()]).toEqual(
      expect.arrayContaining([
        'application/x-t3d-asset',
        'application/x-t3d-asset+model',
        'application/x-t3d-cloud-asset',
      ]),
    )
    // No path: a reader wanting a file of the project finds none, and no folder takes it.
    expect(mesh.data.get('application/x-t3d-asset')).not.toContain('path')
    expect(mesh.data.has('application/x-t3d-content-paths')).toBe(false)
    expect(mesh.dataTransfer.effectAllowed).toBe('copy')
    // A sky is a picture to whatever takes it.
    expect([...carried('the b').data.keys()]).toContain('application/x-t3d-asset+texture')
    expect(actAction).not.toHaveBeenCalled()
  })

  it('veils a tile while it comes down', async () => {
    browse.mockResolvedValue(page([asset('a')]))
    useCloud.setState({ moving: ['a'] })
    render(<AssetBrowser />)

    expect(
      await screen.findByRole('img', { name: i18n.t('assets.badge.fetching') }),
    ).toBeInTheDocument()
    expect(screen.getByRole('status')).toBeInTheDocument()
  })

  it('only picks on a single press: nothing comes down and nothing moves', async () => {
    browse.mockResolvedValue(page([asset('a')]))
    render(<AssetBrowser />)

    await userEvent.click(await screen.findByText('the a'))

    expect(useCloud.getState().picked).toEqual(['a'])
    expect(actAction).not.toHaveBeenCalled()
    expect(useContentStore.getState().browsedSource).toBe('mine')
  })
})
