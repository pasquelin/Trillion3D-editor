import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CloudPage } from '@shared/domain/cloudAsset'
import type { ApiFailure } from '@shared/domain/failure'
import {
  actionNamed,
  defineAction,
  registerActions,
  runAction,
  toolDescriptors,
} from '@/core/actions/registry'
import { useImports } from '@/features/content/ImportProgress/importQueue'
import { useContentStore } from '@/features/content/contentStore'
import { CONTENT_VIEW_ACTIONS } from '@/features/content/viewActions'
import { rememberRemoteAssets } from '@/project/remoteAssets'
import type { PullOutcome, PullWatch } from '@/services/provider/libraryPull'
import { clearLog, useLogStore } from '@/stores/editor'
import { useProjectStore } from '@/stores/project'
import { ok } from '@/testing/actions-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { openInStore } from '@/testing/project-fixtures'
import type { ProjectAim } from '@/stores/project'
import { z } from 'zod'
import { i18n } from '@/i18n/i18n'
import { CLOUD_ACTIONS } from './actions'
import { useCloud } from './cloudStore'

const service = vi.hoisted(() => ({
  browse: vi.fn(),
  pull: vi.fn(),
}))

vi.mock('@/services/generation', () => ({ generation: { library: service } }))

/** Reveals a panel in a shell the suite does not mount. */
vi.mock('@/features/shell/panels', () => ({ revealPanel: () => undefined }))

const compiled = vi.fn()

const asset = {
  id: 'asset_1',
  name: 'stone',
  type: 'image',
  remoteType: 'txt2img',
  ownerId: '',
  createdAt: '',
  updatedAt: '',
  privacy: 'private',
  tags: [],
  collectionIds: [],
}

const page = (over: Partial<CloudPage> = {}): CloudPage => ({
  // `as`: a literal's `type` widens to string outside its own annotation.
  assets: [asset as CloudPage['assets'][number]],
  cursor: null,
  ...over,
})

beforeAll(() => {
  if (actionNamed('cloud.pull')) return
  registerActions([
    ...CLOUD_ACTIONS,
    ...CONTENT_VIEW_ACTIONS,
    defineAction({
      name: 'compile.model',
      title: 'actions.compile.model',
      description: 'Compiles a model.',
      input: z.object({ path: z.string() }),
      risk: 'files',
      run: ({ path }) => compiled(path),
    }),
  ])
})

beforeEach(() => {
  service.browse.mockReset()
  service.pull.mockReset()
  compiled.mockReset()
  useImports.setState({ progress: {} })
  useCloud.setState({ moving: [], picked: [], shown: 0 })
  openInStore(memoryFileSystem({}))
  useProjectStore.setState({ roles: {} })
})

describe('cloud.browseAccountLibrary', () => {
  it('is a read: an agent may call it any number of times', () => {
    expect(actionNamed('cloud.browseAccountLibrary')?.risk).toBe('read')
  })

  it('reaches an agent as a tool, its input described', () => {
    const names = toolDescriptors().map(tool => tool.name)
    expect(names).toEqual(expect.arrayContaining(['cloud_browseAccountLibrary', 'cloud_pull']))
  })

  it('hands the query to the library, and the page back', async () => {
    service.browse.mockResolvedValue(page({ cursor: 'next' }))

    const data = await ok('cloud.browseAccountLibrary', {
      text: 'stone',
      types: ['image'],
      pageSize: 10,
    })

    expect(service.browse).toHaveBeenCalledWith({ text: 'stone', types: ['image'], pageSize: 10 })
    expect(data).toMatchObject({ cursor: 'next', assets: [{ id: 'asset_1', file: null }] })
  })

  it('says which file of the open project already holds an asset', async () => {
    const fs = memoryFileSystem({ 'Images/stone.png': new Uint8Array([1]) })
    openInStore(fs)
    await rememberRemoteAssets(fs, [{ assetId: 'asset_1', path: 'Images/stone.png' }])
    service.browse.mockResolvedValue(page())

    const data = await ok('cloud.browseAccountLibrary', {})

    expect(data).toMatchObject({ assets: [{ id: 'asset_1', file: 'Images/stone.png' }] })
  })

  it('reads without a project open: it is the account that is read', async () => {
    openInStore(null)
    service.browse.mockResolvedValue(page())

    expect(await ok('cloud.browseAccountLibrary', {})).toMatchObject({ cursor: null })
  })

  it('refuses a kind that is not one, listing those that are', async () => {
    const result = await runAction('cloud.browseAccountLibrary', { types: ['animation'] }, 'mcp')

    expect(result.ok).toBe(false)
    expect(service.browse).not.toHaveBeenCalled()
  })

  it('refuses relevance with nothing to rank against', async () => {
    const result = await runAction('cloud.browseAccountLibrary', { order: 'relevance' }, 'mcp')

    expect(result).toMatchObject({ ok: false })
    expect(result.ok === false && result.error).toContain('text')
  })

  const refusals: readonly (readonly [ApiFailure, string])[] = [
    ['missing', 'accounts.add'],
    ['invalid-credentials', 'accounts.activate'],
    ['rate-limited', 'in a minute'],
    ['network', 'network'],
  ]
  it.each(refusals)(
    'reads a %s refusal as a sentence with the way forward',
    async (refused, forward) => {
      service.browse.mockResolvedValue({ assets: [], cursor: null, refused })

      const result = await runAction('cloud.browseAccountLibrary', {}, 'mcp')

      expect(result.ok === false && result.error).toContain(forward)
    },
  )
})

describe('cloud.pull', () => {
  const answering = (outcomes: PullOutcome[]) =>
    service.pull.mockImplementation(
      async (_aim: ProjectAim, _ids: readonly string[], watch: PullWatch) => {
        watch.read(outcomes.map(one => ({ id: one.assetId, name: one.assetId })))
        for (const one of outcomes) {
          if (watch.started(one.assetId)) watch.settled(one)
        }
        return outcomes
      },
    )

  it('writes files: it never goes through as a read', () => {
    expect(actionNamed('cloud.pull')?.risk).toBe('files')
  })

  it('wants a project to write into, and says so', async () => {
    openInStore(null)

    const result = await runAction('cloud.pull', { remoteAssetIds: ['a'] }, 'mcp')

    expect(result).toEqual({ ok: false, error: 'No project is open' })
  })

  it('answers what each asset did, in the words an agent reads', async () => {
    answering([
      { assetId: 'a', status: 'landed', path: 'Images/a.png' },
      { assetId: 'b', status: 'held', path: 'Images/b.png' },
      { assetId: 'c', status: 'failed', error: 'server' },
      { assetId: 'd', status: 'stopped' },
    ])

    expect(await ok('cloud.pull', { remoteAssetIds: ['a', 'b', 'c', 'd'] })).toEqual({
      outcomes: [
        { assetId: 'a', ok: true, path: 'Images/a.png' },
        { assetId: 'b', ok: true, path: 'Images/b.png', alreadyHere: true },
        { assetId: 'c', ok: false, error: 'server', reason: expect.stringContaining('later') },
        { assetId: 'd', ok: false, error: 'stopped' },
      ],
    })
  })

  it('compiles and offers nothing once the project changed, and says so in one line', async () => {
    clearLog()
    service.pull.mockImplementation(
      async (_aim: ProjectAim, _ids: readonly string[], watch: PullWatch) => {
        const outcomes: PullOutcome[] = [
          { assetId: 'a', status: 'landed', path: 'Models/a.glb' },
          { assetId: 'b', status: 'stopped', projectChanged: true },
          { assetId: 'c', status: 'stopped', projectChanged: true },
        ]
        watch.read(outcomes.map(one => ({ id: one.assetId, name: one.assetId })))
        for (const one of outcomes) {
          watch.started(one.assetId)
          watch.settled(one)
        }
        // Another project opened while the files came down.
        openInStore(memoryFileSystem({}), 'other')
        return outcomes
      },
    )

    const answer = await ok('cloud.pull', { remoteAssetIds: ['a', 'b', 'c'] })

    expect(compiled).not.toHaveBeenCalled()
    // The landed row is not offered, and the stopped ones are gone: no row says anything of B.
    expect(useImports.getState().progress).toEqual({})
    expect(
      useLogStore
        .getState()
        .entries.filter(entry => entry.level !== 'info')
        .map(entry => entry.text),
    ).toEqual([i18n.t('content.log.pullProjectChanged')])
    expect(answer).toMatchObject({
      outcomes: expect.arrayContaining([
        {
          assetId: 'b',
          ok: false,
          error: 'stopped',
          reason: expect.stringContaining('closed or changed'),
        },
      ]),
    })
  })

  it('says in one line what a round trip of the project stopped, and compiles what landed', async () => {
    clearLog()
    const files = memoryFileSystem({})
    openInStore(files)
    service.pull.mockImplementation(
      async (_aim: ProjectAim, _ids: readonly string[], watch: PullWatch) => {
        const outcomes: PullOutcome[] = [
          { assetId: 'a', status: 'landed', path: 'Models/a.glb' },
          { assetId: 'b', status: 'stopped', projectChanged: true },
        ]
        watch.read(outcomes.map(one => ({ id: one.assetId, name: one.assetId })))
        for (const one of outcomes) {
          watch.started(one.assetId)
          watch.settled(one)
        }
        // Another project opened while the files came down, then this one again.
        openInStore(memoryFileSystem({}), 'other')
        openInStore({ ...files })
        return outcomes
      },
    )

    await ok('cloud.pull', { remoteAssetIds: ['a', 'b'] })

    expect(compiled).toHaveBeenCalledWith('Models/a.glb')
    expect(
      useLogStore
        .getState()
        .entries.filter(entry => entry.level !== 'info')
        .map(entry => entry.text),
    ).toEqual([i18n.t('content.log.pullProjectBack')])
  })

  it('lands where a folder was named, held to the project’s own folders', async () => {
    openInStore(memoryFileSystem({ 'Props/crate.txt': new Uint8Array() }))
    answering([{ assetId: 'a', status: 'landed', path: 'Props/a.png' }])

    await ok('cloud.pull', { remoteAssetIds: ['a'], folder: 'Props' })
    // The project it was asked in, the one it lands in and is checked against after.
    expect(service.pull.mock.lastCall?.[0]).toEqual({ id: 'project', storage: 'memory' })
    expect(service.pull.mock.lastCall?.[3]).toBe('Props')

    const missing = await runAction(
      'cloud.pull',
      { remoteAssetIds: ['a'], folder: 'Nowhere' },
      'mcp',
    )
    const trash = await runAction('cloud.pull', { remoteAssetIds: ['a'], folder: '.trash' }, 'mcp')
    expect(missing.ok === false && missing.error).toContain('No folder at Nowhere')
    expect(trash.ok).toBe(false)
  })

  it('compiles the models that landed, and them alone', async () => {
    answering([
      { assetId: 'a', status: 'landed', path: 'Models/a.glb' },
      { assetId: 'b', status: 'landed', path: 'Images/b.png' },
      { assetId: 'c', status: 'held', path: 'Models/c.glb' },
    ])

    await ok('cloud.pull', { remoteAssetIds: ['a', 'b', 'c'] })
    await vi.waitFor(() => expect(compiled).toHaveBeenCalledTimes(1))

    expect(compiled).toHaveBeenCalledWith('Models/a.glb')
  })

  it('moves nothing: no folder is browsed, nothing is picked', async () => {
    answering([{ assetId: 'a', status: 'landed', path: 'Images/a.png' }])
    const before = useContentStore.getState()

    await ok('cloud.pull', { remoteAssetIds: ['a'] })

    const after = useContentStore.getState()
    expect(after.walk).toBe(before.walk)
    expect(after.selection).toBe(before.selection)
  })

  /** What the Output Log says went wrong: an error is also a notification, until dismissed. */
  const errorsSaid = () =>
    useLogStore
      .getState()
      .unread.filter(entry => entry.level === 'error')
      .map(entry => entry.text)

  it('draws no row in the panel, come what may: the tile says it is coming', async () => {
    answering([{ assetId: 'a', status: 'failed', error: 'network' }])
    await ok('cloud.pull', { remoteAssetIds: ['a'] })
    answering([
      { assetId: 'b', status: 'landed', path: 'Images/b.png' },
      { assetId: 'c', status: 'held', path: 'Images/c.png' },
    ])
    await ok('cloud.pull', { remoteAssetIds: ['b', 'c'] })

    expect(useImports.getState().progress).toEqual({})
  })

  it('says a rate limit as spent, not as a retry under way', async () => {
    clearLog()
    answering([{ assetId: 'a', status: 'failed', error: 'rate-limited' }])

    await ok('cloud.pull', { remoteAssetIds: ['a'] })

    expect(errorsSaid()[0]).toContain(i18n.t('errors.rateLimited'))
  })

  it('notifies of a failure, with the sentence for its code', async () => {
    clearLog()
    answering([{ assetId: 'a', status: 'failed', error: 'network' }])

    await ok('cloud.pull', { remoteAssetIds: ['a'] })

    expect(errorsSaid()[0]).toContain(i18n.t('errors.network'))
  })

  it('says a refusal of every asset once, not once per asset', async () => {
    service.pull.mockImplementation(
      async (_aim: ProjectAim, _ids: readonly string[], watch: PullWatch) => {
        const refused: PullOutcome[] = ['a', 'b', 'c'].map(assetId => ({
          assetId,
          status: 'failed',
          error: 'invalid-credentials',
        }))
        for (const one of refused) watch.settled(one)
        return refused
      },
    )
    clearLog()

    await ok('cloud.pull', { remoteAssetIds: ['a', 'b', 'c'] })

    const said = errorsSaid()
    expect(said).toHaveLength(1)
    expect(said[0]).toContain(i18n.t('assets.count', { count: 3 }))
    expect(said[0]).toContain(i18n.t('errors.invalidCredentials'))
  })

  it('marks the assets moving until the transfer ends', async () => {
    let release: () => void = () => undefined
    service.pull.mockImplementation(
      () => new Promise<PullOutcome[]>(resolve => (release = () => resolve([]))),
    )

    const pending = runAction('cloud.pull', { remoteAssetIds: ['a'] })
    await vi.waitFor(() => expect(useCloud.getState().moving).toEqual(['a']))
    await vi.waitFor(() => expect(service.pull).toHaveBeenCalled())
    release()
    await pending

    await vi.waitFor(() => expect(useCloud.getState().moving).toEqual([]))
  })

  it('takes one transfer at a time: a second press waits its turn', async () => {
    let release: () => void = () => undefined
    service.pull
      .mockImplementationOnce(
        () => new Promise<PullOutcome[]>(resolve => (release = () => resolve([]))),
      )
      .mockResolvedValue([])

    const first = runAction('cloud.pull', { remoteAssetIds: ['a'] })
    const second = runAction('cloud.pull', { remoteAssetIds: ['b'] })
    await vi.waitFor(() => expect(service.pull).toHaveBeenCalledTimes(1))
    release()
    await Promise.all([first, second])

    expect(service.pull).toHaveBeenCalledTimes(2)
  })

  it('lands one waiting its turn in the project it was asked in, its folder checked there', async () => {
    openInStore(memoryFileSystem({ 'Props/crate.txt': new Uint8Array() }), 'asked')
    let release: () => void = () => undefined
    service.pull
      .mockImplementationOnce(
        () => new Promise<PullOutcome[]>(resolve => (release = () => resolve([]))),
      )
      .mockResolvedValue([])

    const first = runAction('cloud.pull', { remoteAssetIds: ['a'] })
    const second = runAction('cloud.pull', { remoteAssetIds: ['b'], folder: 'Props' })
    await vi.waitFor(() => expect(service.pull).toHaveBeenCalledTimes(1))
    // Another project, with no such folder, opens while the second waits.
    openInStore(memoryFileSystem({}), 'other')
    release()
    await Promise.all([first, second])

    expect(service.pull.mock.lastCall?.[0]).toEqual({ id: 'asked', storage: 'memory' })
    expect(service.pull.mock.lastCall?.[3]).toBe('Props')
  })
})

describe('content.view on the library', () => {
  it('shows the library in place of the project, and a folder leaves it', async () => {
    expect(await ok('content.view', { source: 'mine' })).toMatchObject({ source: 'mine' })
    expect(useContentStore.getState().browsedSource).toBe('mine')

    expect(await ok('content.view', { folder: '' })).toMatchObject({ source: null })
  })

  it('searches and filters the library, leaving the project as it was', async () => {
    await ok('content.view', { folder: '', search: 'project word' })
    await ok('content.view', { source: 'mine' })

    const seen = await ok('content.view', { search: 'moss', types: ['mesh'], view: 'list' })

    expect(seen).toMatchObject({ search: 'moss', types: ['mesh'], view: 'list' })
    expect(useContentStore.getState().collection.search).toBe('project word')
    await ok('content.view', { source: null })
  })

  it('empties the type filter with []', async () => {
    await ok('content.view', { source: 'mine', types: ['mesh'] })

    expect(await ok('content.view', { types: [] })).toMatchObject({ types: [] })
    await ok('content.view', { source: null })
  })
})
