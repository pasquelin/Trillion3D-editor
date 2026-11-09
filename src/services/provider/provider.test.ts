import { describe, expect, it, vi } from 'vitest'
import { isFinished, type Job } from '@shared/domain/job'
import { REMOTE_ASSETS_FILE } from '@shared/domain/project'
import { aimAtProject, currentProject, ProjectChanged, type ProjectAim } from '@/stores/project'
import { freePathAmong } from '@/features/content/fileOps'
import { onDisk } from '@/project/fileOps'
import { heldRemoteAssets } from '@/project/remoteAssets'
import {
  accountOf,
  activeOnly,
  crowdedManager,
  managerDeps,
  noteStore,
} from '@/testing/jobManager-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { openInStore } from '@/testing/project-fixtures'
import { readJson, walkEntries, type FileSystem } from '@/vfs/types'
import {
  accountFingerprint,
  activateAccount,
  addAccount,
  EMPTY_BOOK,
  removeAccount,
  summariesOf,
} from './accounts'
import { createAssetInputResolver, projectFileValue } from './assetInputs'
import {
  createCollector,
  generatedName,
  rememberLanded,
  type RemoteLanding,
  type RemoteOutput,
} from './collector'
import { createJobManager } from './jobManagerFactory'
import {
  RETAINED_JOBS,
  type AssetCollector,
  type JobManagerDeps,
  type JobRunner,
  type RemoteJob,
} from './jobManagerContract'
import type { PersistedJob } from './jobStore'
import {
  createRateLimiters,
  limitedTransport,
  ORDINARY_REQUESTS_PER_WINDOW,
  URGENT_HEADER,
} from './rateLimiter'
import { createRetry } from './retry'
import { CLOUD_IDS } from '@shared/domain/aiCloud'
import { adapterOf } from './clouds'
import { createModelRegistry } from './modelRegistryFactory'
import type { ListRequest, ModelCatalog } from './modelRegistryContract'
import { familyOf, translateSchema } from './schema'
import { matches } from './modelRegistryContract'

const credentials = { key: 'k', secret: 's' }
const providerId = 'scenario'

describe('the account book', () => {
  it('makes the first key of a cloud its active one, and hands it on when removed', () => {
    let book = addAccount(EMPTY_BOOK, { id: 'a', name: 'Studio', credentials, providerId })
    book = addAccount(book, { id: 'b', name: 'Client', credentials, providerId })
    expect(summariesOf(book).map(one => one.active)).toEqual([true, false])

    book = activateAccount(book, 'b')
    expect(summariesOf(book).map(one => one.active)).toEqual([false, true])

    book = removeAccount(book, 'b')
    expect(summariesOf(book)).toEqual([{ id: 'a', name: 'Studio', providerId, active: true }])
  })

  it('refuses a name another account already carries', () => {
    const book = addAccount(EMPTY_BOOK, { id: 'a', name: 'Studio', credentials, providerId })
    expect(() => addAccount(book, { id: 'b', name: 'studio', credentials, providerId })).toThrow(
      'duplicate',
    )
  })

  // A job outliving the tab finds its key by it, even once the key was removed and added back.
  it('names a key by a fingerprint of the key alone', () => {
    expect(accountFingerprint({ key: 'k', secret: 'a' })).toBe(
      accountFingerprint({ key: 'k', secret: 'b' }),
    )
    expect(accountFingerprint({ key: 'k', secret: 's' })).not.toBe(
      accountFingerprint({ key: 'other', secret: 's' }),
    )
  })
})

describe('generated names', () => {
  it('reads the prompt, cut on a word, numbered only in a series', () => {
    expect(generatedName({ prompt: 'a red  robot\nwaving', label: 'M', index: 0, total: 1 })).toBe(
      'a red robot waving',
    )
    expect(generatedName({ label: 'Hunyuan 3D', index: 1, total: 3 })).toBe('Hunyuan 3D 2')
    expect(generatedName({ prompt: 'x'.repeat(80), label: 'M', index: 0, total: 1 })).toHaveLength(
      60,
    )
    // The editor's own file-name rule: no separator, and never a hidden file.
    expect(generatedName({ prompt: 'a/b:c', label: 'M', index: 0, total: 1 })).toBe('a-b-c')
    expect(generatedName({ prompt: '.robot', label: 'M', index: 0, total: 1 })).toBe('robot')
  })
})

/** A project's files, opened in the store as the one the editor shows. */
function opened(files: Record<string, Uint8Array>): FileSystem {
  const fs = memoryFileSystem(files)
  openInStore(fs)
  return fs
}

/** The paths a collect answers, for the suites about names. */
const pathsOf = async (landed: Promise<RemoteLanding[]>): Promise<string[]> =>
  (await landed).map(({ path }) => path)

/** Every file and folder of `fs`, by path. */
const filesOf = async (fs: FileSystem): Promise<string[]> =>
  (await walkEntries(fs, '')).map(entry => entry.path)

describe('the collector', () => {
  it('files each output in the folder of its kind, under a free name', async () => {
    const fs = opened({ 'Models/robot.glb': new Uint8Array([0]) })
    const collect = createCollector({
      retrieveAll: async ids =>
        ids.map(id =>
          id === 'mesh'
            ? { url: 'https://cdn/x.glb', kind: 'model', extension: '.glb', words: 'robot' }
            : null,
        ),
      download: async () => new Uint8Array([1, 2]),
      folderOf: async (_, kind) => (kind === 'model' ? 'Models' : 'Images'),
      freePath: async (_, path) => (path === 'Models/robot.glb' ? 'Models/robot 2.glb' : path),
    })
    // `as`: the collector reads the label alone.
    const job = { label: 'Model' } as Job
    expect(await collect(aimAtProject(), job, ['mesh'])).toEqual([
      { assetId: 'mesh', path: 'Models/robot 2.glb' },
    ])
    // What is data about an asset (json, text) is not filed.
    expect(await collect(aimAtProject(), job, ['data'])).toEqual([])
    expect(await fs.read('Models/robot 2.glb')).toEqual(new Uint8Array([1, 2]))
  })

  it('names the files after what the person wrote, when the output does not say it', async () => {
    opened({})
    const collect = createCollector({
      retrieveAll: async ids =>
        ids.map(id =>
          id === 'echoed'
            ? { url: 'https://cdn/x.glb', kind: 'model', extension: '.glb', words: 'sent words' }
            : { url: 'https://cdn/y.glb', kind: 'model', extension: '.glb' },
        ),
      download: async () => new Uint8Array([1]),
      folderOf: async () => 'Models',
      freePath: async (_, path) => path,
    })
    // `as`: the collector reads the label and the prompt alone.
    const job = { label: 'Voxel Crafter 1.0', prompt: 'a small wooden crate' } as Job
    const aim = aimAtProject()
    expect(await pathsOf(collect(aim, job, ['silent']))).toEqual([
      'Models/a small wooden crate.glb',
    ])
    // The person's words win over what the API says back, as ADS's `authored` does.
    expect(await pathsOf(collect(aim, job, ['echoed']))).toEqual([
      'Models/a small wooden crate.glb',
    ])
    // `as`: as above.
    const unprompted = { label: 'Voxel Crafter 1.0' } as Job
    expect(await pathsOf(collect(aim, unprompted, ['silent']))).toEqual([
      'Models/Voxel Crafter 1.0.glb',
    ])
  })

  describe('once the project changed', () => {
    const ROBOT: RemoteOutput = {
      url: 'https://cdn/x.glb',
      kind: 'model',
      extension: '.glb',
      words: 'robot',
    }

    type Moment = 'download' | 'folder' | 'name'
    const MOMENTS: Moment[] = ['download', 'folder', 'name']

    /** A collect whose project another replaces at `when`; answers both, to read after. */
    async function collectAcross(when: Moment) {
      const first = opened({})
      const next = memoryFileSystem({})
      const leave = () => openInStore(next, 'next')
      const collect = createCollector({
        retrieveAll: async () => [ROBOT],
        download: async () => {
          if (when === 'download') leave()
          return new Uint8Array([1])
        },
        // As `folderFor` does, the folder is laid in the files it is handed.
        folderOf: async out => {
          if (when === 'folder') leave()
          await out.mkdir('Models')
          return 'Models'
        },
        freePath: async (_, path) => {
          if (when === 'name') leave()
          return path
        },
      })
      // `as`: the collector reads the label alone.
      const collected = collect(aimAtProject(), { label: 'Model' } as Job, ['mesh'])
      await expect(collected).rejects.toBeInstanceOf(ProjectChanged)
      return { first, next }
    }

    it.each(MOMENTS)(
      'writes nothing into either project when it changes during the %s',
      async when => {
        const { first, next } = await collectAcross(when)

        // No file in either: the folder laid before the change is all that stays.
        expect(await filesOf(first)).toEqual(when === 'name' ? ['Models'] : [])
        expect(await filesOf(next)).toEqual([])
      },
    )

    it('lands in its project closed and opened again during the downloads', async () => {
      const first = opened({})
      const collect = createCollector({
        retrieveAll: async () => [ROBOT],
        download: async () => {
          openInStore(null)
          // A new opening, its own files object over the same files: Open Recent on it.
          openInStore({ ...first })
          return new Uint8Array([1])
        },
        folderOf: async () => 'Models',
        freePath: async (_, path) => path,
      })

      // `as`: the collector reads the label alone.
      expect(await collect(aimAtProject(), { label: 'Model' } as Job, ['mesh'])).toEqual([
        { assetId: 'mesh', path: 'Models/robot.glb' },
      ])
      expect(await first.read('Models/robot.glb')).toEqual(new Uint8Array([1]))
    })
  })

  // Left with no line nor note, they would sit beside the retry's own as « brick 2 ».
  it('takes back the files it wrote when another write fails, and fails', async () => {
    const files = memoryFileSystem({})
    openInStore({
      ...files,
      write: async (path, data) => {
        if (path === 'Images/brick 2.png') throw new Error('quota')
        await files.write(path, data)
      },
    })
    const collect = createCollector({
      retrieveAll: async ids =>
        ids.map(id => ({ url: `https://cdn/${id}.png`, kind: 'texture', extension: '.png' })),
      download: async () => new Uint8Array([1]),
      folderOf: async () => 'Images',
      freePath: async (_, path) => path,
    })

    // `as`: the collector reads the label and the prompt alone.
    const collected = collect(aimAtProject(), { label: 'Image', prompt: 'brick' } as Job, [
      'one',
      'two',
    ])
    await expect(collected).rejects.toThrow('quota')
    expect(await filesOf(files)).toEqual(['Images'])
  })

  it('numbers the files of a series alone, never the data beside them', async () => {
    opened({})
    const collect = createCollector({
      retrieveAll: async ids =>
        ids.map(id =>
          id === 'data'
            ? null
            : { url: `https://cdn/${id}.png`, kind: 'texture', extension: '.png' },
        ),
      download: async () => new Uint8Array([1]),
      folderOf: async () => 'Images',
      freePath: async (_, path) => path,
    })
    // `as`: the collector reads the label and the prompt alone.
    const job = { label: 'Image', prompt: 'brick' } as Job
    expect(await collect(aimAtProject(), job, ['data', 'one'])).toEqual([
      { assetId: 'one', path: 'Images/brick.png' },
    ])
    expect(await collect(aimAtProject(), job, ['one', 'data', 'two'])).toEqual([
      { assetId: 'one', path: 'Images/brick 1.png' },
      { assetId: 'two', path: 'Images/brick 2.png' },
    ])
  })

  it('asks where a file lands knowing the job it comes from', async () => {
    const asked: [string, string][] = []
    opened({})
    const collect = createCollector({
      retrieveAll: async () => [
        { url: 'https://cdn/x.png', kind: 'texture', extension: '.png', words: 'brick' },
      ],
      download: async () => new Uint8Array([1]),
      folderOf: async (_, kind, job) => {
        asked.push([kind, job.targetId])
        return 'Materials'
      },
      freePath: async (_, path) => path,
    })
    // `as`: the collector reads the label and what it hands to `folderOf` alone.
    const job = { label: 'Texture', targetId: 'model_texture' } as Job
    expect(await pathsOf(collect(aimAtProject(), job, ['one']))).toEqual(['Materials/brick.png'])
    expect(asked).toEqual([['texture', 'model_texture']])
  })
})

describe('the asset input resolver', () => {
  it('uploads each project file a body names once, and leaves the rest alone', async () => {
    const uploads: string[] = []
    const fs = memoryFileSystem({ 'Images/ref.png': new Uint8Array([1]) })
    const resolve = createAssetInputResolver({
      revisionOf: () => 0,
      small: async name => {
        uploads.push(name)
        return `asset_${name}`
      },
      multipart: async () => 'asset_big',
    })
    const ref = projectFileValue('Images/ref.png')
    expect(
      await resolve({ prompt: 'p', image: ref, references: [ref, 'asset_remote'], count: 2 }, fs),
    ).toEqual({
      prompt: 'p',
      image: 'asset_ref.png',
      references: ['asset_ref.png', 'asset_remote'],
      count: 2,
    })
    expect(uploads).toEqual(['ref.png'])
    // The same file, asked again (a retry, the next generation), is not sent again.
    await resolve({ image: ref }, fs)
    expect(uploads).toEqual(['ref.png'])
    // The same path in another project is another file.
    await resolve({ image: ref }, memoryFileSystem({ 'Images/ref.png': new Uint8Array([2]) }))
    expect(uploads).toEqual(['ref.png', 'ref.png'])
  })
})

describe('a file going up', () => {
  const sentWith = () => {
    const parts: { name: string; contentType: string; kind: string }[] = []
    const small: string[] = []
    const resolve = createAssetInputResolver({
      revisionOf: () => 0,
      small: async name => {
        small.push(name)
        return 'asset_small'
      },
      multipart: async ({ name, contentType, kind }) => {
        parts.push({ name, contentType, kind })
        return 'asset_parts'
      },
    })
    return { parts, small, resolve }
  }

  it('names its real type and the kind the API sorts it by', async () => {
    const { parts, resolve } = sentWith()
    const fs = memoryFileSystem({ 'Models/big.glb': new Uint8Array(7 * 1024 * 1024) })

    await resolve({ mesh: projectFileValue('Models/big.glb') }, fs)

    expect(parts).toEqual([{ name: 'big.glb', contentType: 'model/gltf-binary', kind: '3d' }])
  })

  // The small route takes pictures: a small sound through it would be refused.
  it('sends sound in parts whatever its size, and a small picture as base64', async () => {
    const { parts, small, resolve } = sentWith()
    const fs = memoryFileSystem({
      'Audio/a.mp3': new Uint8Array([1]),
      'Images/a.png': new Uint8Array([1]),
    })

    await resolve(
      { audio: projectFileValue('Audio/a.mp3'), image: projectFileValue('Images/a.png') },
      fs,
    )

    expect(parts.map(part => part.kind)).toEqual(['audio'])
    expect(small).toEqual(['a.png'])
  })

  it('refuses a file the API does not take before sending any of it', async () => {
    const { parts, small, resolve } = sentWith()
    const fs = memoryFileSystem({ 'Images/a.hdr': new Uint8Array([1]) })

    await expect(resolve({ image: projectFileValue('Images/a.hdr') }, fs)).rejects.toThrow('a.hdr')
    expect([...parts, ...small]).toEqual([])
  })
})

describe('the rate limit transport', () => {
  it('serves an urgent call without sending its mark to the API', async () => {
    const sent: Headers[] = []
    const transport = limitedTransport(
      createRateLimiters({ now: () => 0, delay: async () => undefined }),
      async (_input, init) => {
        sent.push(new Headers(init?.headers))
        return new Response('{}')
      },
    )('account')
    await transport('https://api', { headers: { [URGENT_HEADER]: '1', authorization: 'Basic x' } })
    expect(sent[0]?.has(URGENT_HEADER)).toBe(false)
    expect(sent[0]?.get('authorization')).toBe('Basic x')
  })
})

describe('a refusal that names its delay', () => {
  it('holds a call past the window with a 429 saying when it has room', async () => {
    const transport = limitedTransport(
      createRateLimiters({ now: () => 0, delay: async () => undefined }),
      async () => new Response('{}'),
    )('account')
    for (let call = 0; call < ORDINARY_REQUESTS_PER_WINDOW; call++) await transport('https://api')

    const held = await transport('https://api')

    expect(held.status).toBe(429)
    expect(held.headers.get('retry-after-ms')).toBe('60000')
  })

  it('waits what the refusal asks, capped, and backs off where it asks nothing', async () => {
    const slept: number[] = []
    const refusal = (headers: Record<string, string>) =>
      Object.assign(new Error('busy'), { status: 429, headers: new Headers(headers) })
    const refusals = [
      refusal({ 'retry-after-ms': '1234' }),
      refusal({ 'retry-after': '2' }),
      refusal({ 'retry-after-ms': '999999' }),
      refusal({}),
    ]
    const retry = createRetry({
      maxRetries: refusals.length,
      sleep: async ms => {
        slept.push(ms)
      },
    })

    await retry(async () => {
      const next = refusals.shift()
      if (next) throw next
    })

    expect(slept.slice(0, 3)).toEqual([1234, 2000, 60_000])
    // The fourth attempt's backoff: eight seconds, spread by a fifth either way.
    expect(slept[3]).toBeGreaterThanOrEqual(6400)
    expect(slept[3]).toBeLessThanOrEqual(9600)
  })
})

/** What a finished job's collect lands. */
const LANDED: RemoteLanding[] = [{ assetId: 'out', path: 'Models/out.glb' }]

describe('the job manager', () => {
  it('submits, polls until done, collects, indexes, and forgets the note', async () => {
    const polls: RemoteJob[] = [
      { jobId: 'r1', status: 'in-progress', progress: 0.5, assetIds: [] },
      { jobId: 'r1', status: 'success', assetIds: ['out'], cost: 12 },
    ]
    const runner: JobRunner = {
      submit: async () => ({ jobId: 'r1', status: 'queued', assetIds: [], cost: 12 }),
      poll: async () => polls.shift() ?? { jobId: 'r1', status: 'success', assetIds: ['out'] },
      cancel: async () => undefined,
    }
    const persisted: number[] = []
    const kept: (string | undefined)[] = []
    const order: string[] = []
    const indexed: RemoteLanding[] = []
    let collectedFor: string | undefined
    let settled: () => void = () => undefined
    const done = new Promise<void>(resolve => (settled = resolve))
    const manager = createJobManager(
      managerDeps({
        accounts: activeOnly(
          accountOf(runner, async (_, job) => {
            collectedFor = job.prompt
            order.push('files')
            return [{ assetId: 'out', path: 'Models/out.glb' }]
          }),
        ),
        index: async (_, landed) => {
          order.push('lines')
          indexed.push(...landed)
          return [...landed]
        },
        persist: async unfinished => {
          persisted.push(unfinished.length)
          kept.push(...unfinished.map(one => one.prompt))
        },
        onProgress: progress => {
          if (progress.status === 'succeeded') settled()
        },
      }),
    )
    manager.submit({ id: 'model_x' }, 'Model X', { prompt: 'robot' })
    await done
    const [job] = manager.list()
    expect(job).toMatchObject({ status: 'succeeded', assetIds: ['Models/out.glb'], cost: 12 })
    // The lines after their files, each naming the file that holds its asset.
    expect(order).toEqual(['files', 'lines'])
    expect(indexed).toEqual([{ assetId: 'out', path: 'Models/out.glb' }])
    // Kept while it ran, dropped once its output landed.
    expect(persisted.at(0)).toBe(1)
    expect(persisted.at(-1)).toBe(0)
    // What the person wrote travels with the job, to its note and to the files it names.
    expect(job?.prompt).toBe('robot')
    expect(kept.at(0)).toBe('robot')
    expect(collectedFor).toBe('robot')
  })
})

describe('a generation collected while its project changed', () => {
  const finished: RemoteJob = { jobId: 'r1', status: 'success', assetIds: ['out'] }
  const runner: JobRunner = {
    submit: async () => finished,
    poll: async () => finished,
    cancel: async () => undefined,
  }
  /** A manager collecting with `collect`, the open project the one `open` names, if any. */
  const managerWith = (
    collect: AssetCollector,
    open: () => string | null,
    deps: Partial<JobManagerDeps> = {},
  ) =>
    createJobManager(
      managerDeps({
        accounts: activeOnly(accountOf(runner, collect)),
        project: () => {
          const id = open()
          return id === null
            ? null
            : { aim: { id, storage: 'memory' }, name: id, files: memoryFileSystem({}) }
        },
        ...deps,
      }),
    )

  // Taken again by the collect or the index, after an await, the aim would name whichever is open.
  it('hands its files and their lines the very project it found open', async () => {
    const answered: ProjectAim[] = []
    const handed: [ProjectAim, ProjectAim | undefined][] = []
    const manager = managerWith(
      async aim => {
        handed.push([aim, answered.at(-1)])
        return LANDED
      },
      () => 'p',
      {
        project: () => {
          // A new aim at each ask: the one handed on is the one its check was answered.
          const aim: ProjectAim = { id: 'p', storage: 'memory' }
          answered.push(aim)
          return { aim, name: 'p', files: memoryFileSystem({}) }
        },
        index: async (aim, landed) => {
          handed.push([aim, answered.at(-1)])
          return [...landed]
        },
      },
    )

    manager.submit({ id: 'model_x' }, 'Model X', {})

    await vi.waitFor(() => expect(manager.list()[0]?.status).toBe('succeeded'))
    expect(handed).toHaveLength(2)
    for (const [aim, checked] of handed) expect(aim).toBe(checked)
  })

  it('collects again at once when its project is open again', async () => {
    let collects = 0
    const manager = managerWith(
      async () => {
        collects += 1
        // Refused while its project was away, which opened again before the refusal was told.
        if (collects === 1) throw new ProjectChanged()
        return LANDED
      },
      () => 'p',
    )

    manager.submit({ id: 'model_x' }, 'Model X', {})

    await vi.waitFor(() => expect(manager.list()[0]?.status).toBe('succeeded'))
    expect(collects).toBe(2)
    expect(manager.list()[0]?.assetIds).toEqual(['Models/out.glb'])
  })

  it('waits for its project, never failed, while another one is open', async () => {
    let open = 'p'
    const recorded: string[] = []
    const manager = managerWith(
      async () => {
        open = 'other'
        throw new ProjectChanged()
      },
      () => open,
      { record: report => void recorded.push(report.messageKey) },
    )

    manager.submit({ id: 'model_x' }, 'Model X', {})

    await vi.waitFor(() => expect(recorded).toContain('activity.jobWaitsForProject'))
    expect(manager.list()).toEqual([])
    expect(recorded).not.toContain('activity.jobFailed')
  })

  // Collected anew, its files downloaded twice landed as « robot 2 » beside the first.
  it('lands one copy, indexed, when its project leaves and comes back as its lines are written', async () => {
    const files = opened({})
    let downloads = 0
    let away = true
    const collect = createCollector({
      retrieveAll: async () => [
        { url: 'https://cdn/x.glb', kind: 'model', extension: '.glb', words: 'robot' },
      ],
      download: async () => {
        downloads += 1
        return new Uint8Array([1])
      },
      folderOf: async () => 'Models',
      freePath: (fs, path, claimed) => freePathAmong(onDisk(fs), path, claimed),
    })
    let notes: PersistedJob[] = []
    const account = accountOf(runner, collect)
    const manager = createJobManager(
      managerDeps({
        accounts: { active: () => ({ id: 'a', account }), of: () => account },
        project: currentProject,
        index: (aim, landed) => {
          const lines = rememberLanded(aim, landed)
          // A → B as the lines go: the files are in A, their lines refused.
          if (away) openInStore(memoryFileSystem({}), 'next')
          away = false
          return lines
        },
        persist: async unfinished => void (notes = [...unfinished]),
      }),
    )

    manager.submit({ id: 'model_x' }, 'Model X', {})
    await vi.waitFor(() => expect(manager.list()).toEqual([]))
    expect(notes[0]?.landed).toEqual([{ assetId: 'out', path: 'Models/robot.glb' }])

    // B → A: its project, open again, picks its note up (`resumeStored`).
    openInStore({ ...files })
    await manager.resume(notes)
    await vi.waitFor(() => expect(manager.list()[0]?.status).toBe('succeeded'))
    expect(manager.list()[0]?.assetIds).toEqual(['Models/robot.glb'])
    expect(downloads).toBe(1)
    expect((await files.list('Models')).map(entry => entry.path)).toEqual(['Models/robot.glb'])
    expect(await heldRemoteAssets(files, ['out'])).toEqual(new Map([['out', 'Models/robot.glb']]))
    expect(notes).toEqual([])
  })

  // Refused as its project closed and opened again, its lines are asked again at once, its files
  // written on its note as they landed and never again.
  it('writes its files on its note once when their lines are refused and its project is open again', async () => {
    const notes: PersistedJob[] = []
    let asked = 0
    const manager = managerWith(
      async () => LANDED,
      () => 'p',
      {
        index: async (_, landed) => {
          asked += 1
          // Closed and opened again as its lines went: written on the next turn.
          if (asked === 1) throw new ProjectChanged()
          return [...landed]
        },
        persist: async unfinished => void notes.push(...unfinished),
      },
    )

    manager.submit({ id: 'model_x' }, 'Model X', {})

    await vi.waitFor(() => expect(manager.list()[0]?.status).toBe('succeeded'))
    expect(asked).toBe(2)
    expect(manager.list()[0]?.assetIds).toEqual(['Models/out.glb'])
    // As they landed, and never again on the refusal.
    expect(notes.filter(note => note.landed !== undefined)).toHaveLength(1)
  })

  it('keeps its files on its note when their lines fail otherwise', async () => {
    let notes: PersistedJob[] = []
    const manager = managerWith(
      async () => LANDED,
      () => 'p',
      {
        index: async () => {
          throw new Error('disk')
        },
        persist: async unfinished => void (notes = [...unfinished]),
      },
    )

    manager.submit({ id: 'model_x' }, 'Model X', {})

    await vi.waitFor(() => expect(manager.list()[0]?.status).toBe('failed'))
    // What a later attempt is given: those lines alone, never a second download.
    expect(notes[0]?.landed).toEqual(LANDED)
  })

  // Held in memory alone until settled, they were downloaded again by the next launch of a tab
  // closed while their lines waited their turn — landed a second time beside the first.
  it('keeps its files on its note as soon as they land, before their lines', async () => {
    let notes: PersistedJob[] = []
    let atLines: PersistedJob[] = []
    const manager = managerWith(
      async () => LANDED,
      () => 'p',
      {
        index: async (_, landed) => {
          atLines = notes
          return [...landed]
        },
        persist: async unfinished => void (notes = [...unfinished]),
      },
    )

    manager.submit({ id: 'model_x' }, 'Model X', {})

    await vi.waitFor(() => expect(manager.list()[0]?.status).toBe('succeeded'))
    expect(atLines.map(note => note.landed)).toEqual([LANDED])
    // Dropped with it once settled.
    expect(notes).toEqual([])
  })
})

describe('a cancellation that comes too late', () => {
  it('is no longer offered once its outputs land, and stops nothing', async () => {
    const finished: RemoteJob = { jobId: 'r1', status: 'success', assetIds: ['out'] }
    const cancel = vi.fn(async () => undefined)
    const runner: JobRunner = { submit: async () => finished, poll: async () => finished, cancel }
    let land: (landed: RemoteLanding[]) => void = () => undefined
    const told: (boolean | undefined)[] = []
    const manager = createJobManager(
      managerDeps({
        accounts: activeOnly(accountOf(runner, () => new Promise(resolve => (land = resolve)))),
        onProgress: progress => void told.push(progress.landing),
      }),
    )

    manager.submit({ id: 'model_x' }, 'Model X', {})
    await vi.waitFor(() => expect(manager.list()[0]?.landing).toBe(true))
    // Told to the row, which reads it off the progress: the list is not announced again.
    expect(told).toContain(true)
    await manager.cancel('job_1')
    land(LANDED)

    await vi.waitFor(() => expect(manager.list()[0]?.status).toBe('succeeded'))
    expect(cancel).not.toHaveBeenCalled()
  })
})

// Asked by the press and again by the poll loop, the cloud got two requests, which could overlap;
// and settled on its yes, a job that had finished first lost its note as its files landed.
describe('a running job cancelled as it polls', () => {
  const running: RemoteJob = { jobId: 'r1', status: 'in-progress', assetIds: [] }
  /**
   * A job sent running and cancelled while a poll is out: `reply` answers that poll, `fail` refuses
   * it; `noted` names the jobs the notes hold, `written` what they held after each write.
   */
  const cancelledWhilePolled = async (deps: Partial<JobManagerDeps> = {}) => {
    let reply: (remote: RemoteJob) => void = () => undefined
    let fail: (error: unknown) => void = () => undefined
    let polled = false
    const store = noteStore()
    const written: string[][] = []
    const cancel = vi.fn(async () => undefined)
    const runner: JobRunner = {
      submit: async () => running,
      poll: () => {
        polled = true
        return new Promise((resolve, reject) => {
          reply = resolve
          fail = reject
        })
      },
      cancel,
    }
    const manager = createJobManager(
      managerDeps({
        accounts: activeOnly(accountOf(runner, async () => LANDED)),
        persist: async (unfinished, handled) => {
          await store.persist(unfinished, handled)
          written.push(store.noted())
        },
        ...deps,
      }),
    )
    manager.submit({ id: 'model_x' }, 'Model X', {})
    await vi.waitFor(() => expect(polled).toBe(true))
    await manager.cancel('job_1')
    // Marked alone: what the poll answers decides, and the loop asks the cloud.
    expect(cancel).not.toHaveBeenCalled()
    expect(manager.list()[0]?.status).toBe('running')
    expect(store.noted()).toEqual(['job_1'])
    return {
      manager,
      cancel,
      reply: (remote: RemoteJob) => reply(remote),
      fail: (error: unknown) => fail(error),
      noted: store.noted,
      written,
    }
  }

  /** The same job, that poll answered running and the sleep after it held until `wake`. */
  const cancelledAsItSleeps = async (deps: Partial<JobManagerDeps> = {}) => {
    let wake: () => void = () => undefined
    let sleeps = 0
    const cancelled = await cancelledWhilePolled({
      // The sleep before the first poll passes; the next one waits to be woken.
      sleep: () => {
        sleeps += 1
        return sleeps === 1 ? Promise.resolve() : new Promise<void>(resolve => (wake = resolve))
      },
      ...deps,
    })
    cancelled.reply(running)
    await vi.waitFor(() => expect(sleeps).toBe(2))
    expect(cancelled.cancel).not.toHaveBeenCalled()
    return { ...cancelled, wake: () => wake() }
  }

  it('asks the cloud once, after its next sleep, and settles cancelled with its note dropped', async () => {
    const { manager, cancel, noted, wake } = await cancelledAsItSleeps()
    wake()

    await vi.waitFor(() => expect(manager.list()[0]?.status).toBe('cancelled'))
    expect(cancel).toHaveBeenCalledTimes(1)
    expect(noted()).toEqual([])
  })

  // Kept, its note had the next launch poll a job the cloud does not know, and report it failed.
  it('settles cancelled for good when the cloud answers the stop not-found', async () => {
    const recorded: string[] = []
    const { manager, cancel, noted, wake } = await cancelledAsItSleeps({
      record: report => void recorded.push(report.messageKey),
    })
    cancel.mockRejectedValue(Object.assign(new Error('unknown'), { status: 404 }))
    wake()

    await vi.waitFor(() => expect(manager.list()[0]?.status).toBe('cancelled'))
    expect(cancel).toHaveBeenCalledTimes(1)
    expect(manager.list()[0]?.error).toBeUndefined()
    expect(noted()).toEqual([])
    expect(recorded).toEqual(['activity.jobCancelled'])
  })

  it('lands its outputs when that poll says it succeeded, never asking the cloud', async () => {
    const { manager, cancel, reply, written } = await cancelledWhilePolled()

    reply({ jobId: 'r1', status: 'success', assetIds: ['out'] })

    await vi.waitFor(() => expect(manager.list()[0]?.status).toBe('succeeded'))
    expect(manager.list()[0]?.assetIds).toEqual(['Models/out.glb'])
    expect(cancel).not.toHaveBeenCalled()
    // Sent, then its files landed: kept on each write until settled.
    expect(written).toEqual([['job_1'], ['job_1'], []])
  })

  // Settled done whatever the cloud said, a generation still running lost its note: paid for, and
  // never collected.
  it('asks the cloud when its poll fails, and keeps its note when refused', async () => {
    const { manager, cancel, fail, noted } = await cancelledWhilePolled()
    cancel.mockRejectedValue(new Error('busy'))

    fail(Object.assign(new Error('gone'), { status: 503 }))

    await vi.waitFor(() => expect(manager.list()[0]?.status).toBe('cancelled'))
    expect(cancel).toHaveBeenCalledTimes(1)
    expect(noted()).toEqual(['job_1'])
  })

  // Asked to stop a job it no longer knew, the cloud refused, and the note kept had every later
  // launch poll a job the API said does not exist.
  it('settles cancelled for good when its poll answers not-found, never asking the cloud', async () => {
    const { manager, cancel, fail, noted } = await cancelledWhilePolled()

    fail(Object.assign(new Error('unknown'), { status: 404 }))

    await vi.waitFor(() => expect(manager.list()[0]?.status).toBe('cancelled'))
    expect(cancel).not.toHaveBeenCalled()
    expect(noted()).toEqual([])
  })

  it('waits for its project with its note when that project closed as it succeeded', async () => {
    let open = true
    const recorded: string[] = []
    const { manager, reply, noted } = await cancelledWhilePolled({
      project: () =>
        open
          ? { aim: { id: 'p', storage: 'memory' }, name: 'p', files: memoryFileSystem({}) }
          : null,
      record: report => void recorded.push(report.messageKey),
    })
    open = false

    reply({ jobId: 'r1', status: 'success', assetIds: ['out'] })

    await vi.waitFor(() => expect(recorded).toContain('activity.jobWaitsForProject'))
    expect(manager.list()).toEqual([])
    expect(noted()).toEqual(['job_1'])
  })
})

describe('a generation whose files landed', () => {
  const landedNote = (id: string): PersistedJob => ({
    id,
    remoteId: `remote_${id}`,
    targetId: 'model_x',
    label: 'Model X',
    accountId: 'a',
    projectPath: 'p',
    landed: [{ assetId: id, path: `Models/${id}.glb` }],
    createdAt: '2026-11-06T00:00:00.000Z',
  })

  // The cloud has finished: asked to stop a job that succeeded, its fate would hang on the answer.
  it('cannot be cancelled while it writes its lines, and says so', async () => {
    const finished: RemoteJob = { jobId: 'r1', status: 'success', assetIds: [] }
    const cancel = vi.fn(async () => undefined)
    const runner: JobRunner = { submit: async () => finished, poll: async () => finished, cancel }
    let written: () => void = () => undefined
    const lines = new Promise<void>(resolve => (written = resolve))
    const manager = createJobManager(
      managerDeps({
        accounts: { active: () => null, of: () => accountOf(runner, async () => []) },
        index: async (_, landed) => {
          await lines
          return [...landed]
        },
      }),
    )

    await manager.resume([landedNote('job_a')])
    // Said before its lines start: its row shows `queued`, and a cancel there is refused.
    expect(manager.list()[0]).toMatchObject({ status: 'queued', landing: true })
    await manager.cancel('job_a')
    written()

    await vi.waitFor(() => expect(manager.list()[0]?.status).toBe('succeeded'))
    expect(cancel).not.toHaveBeenCalled()
  })

  // Its lines alone are left to write: behind two long videos, it would wait minutes for nothing.
  it('writes its lines without waiting for a slot', async () => {
    const running: RemoteJob = { jobId: 'r1', status: 'in-progress', assetIds: [] }
    const runner: JobRunner = {
      submit: async () => running,
      poll: async () => running,
      cancel: async () => undefined,
    }
    const manager = createJobManager(
      managerDeps({
        accounts: activeOnly(accountOf(runner, async () => [])),
        concurrency: 1,
        // The one slot, held for good by a job that is still running.
        sleep: () => new Promise(() => undefined),
        newId: () => 'job_long',
      }),
    )

    const statusOf = (id: string) => manager.list().find(job => job.id === id)?.status
    manager.submit({ id: 'model_x' }, 'Video', {})
    await vi.waitFor(() => expect(statusOf('job_long')).toBe('running'))
    await manager.resume([landedNote('job_a')])

    await vi.waitFor(() => expect(statusOf('job_a')).toBe('succeeded'))
    expect(statusOf('job_long')).toBe('running')
  })

  // Another tab moved one while its project was closed: its line would name a path no file holds,
  // and the path would go on to a compile.
  it('writes lines for the files still there alone, and answers those', async () => {
    const files = opened({ 'Models/kept.glb': new Uint8Array([1]) })
    const manager = createJobManager(
      managerDeps({ project: currentProject, index: rememberLanded }),
    )

    await manager.resume([
      {
        ...landedNote('job_a'),
        projectPath: 'project',
        landed: [
          { assetId: 'kept', path: 'Models/kept.glb' },
          { assetId: 'moved', path: 'Models/moved.glb' },
        ],
      },
    ])

    await vi.waitFor(() => expect(manager.list()[0]?.status).toBe('succeeded'))
    expect(manager.list()[0]?.assetIds).toEqual(['Models/kept.glb'])
    expect(await readJson(files, REMOTE_ASSETS_FILE)).toEqual({ kept: 'Models/kept.glb' })
  })
})

describe('the job manager across tabs', () => {
  const note = {
    remoteId: 'r1',
    targetId: 'model_x',
    label: 'Model X',
    accountId: 'fingerprint',
    projectPath: 'p',
    createdAt: '2026-11-06T00:00:00.000Z',
  }
  const managerWith = (claim: (id: string) => Promise<boolean>, released: string[]) =>
    createJobManager(managerDeps({ claim, release: id => void released.push(id) }))

  it('brings back the prompt a job was sent with, which names its files', async () => {
    const manager = managerWith(async () => true, [])
    await manager.resume([{ ...note, id: 'job_p', prompt: 'a small wooden crate' }])
    expect(manager.list()[0]?.prompt).toBe('a small wooden crate')
  })

  it('leaves alone a job another tab follows', async () => {
    const manager = managerWith(async () => false, [])
    await manager.resume([{ ...note, id: 'job_a' }])
    expect(manager.list()).toEqual([])
  })

  it('lets a job go once it settles, and never takes one it already holds', async () => {
    const claimed: string[] = []
    const released: string[] = []
    const manager = managerWith(async id => {
      claimed.push(id)
      return true
    }, released)
    // No key holds its account any more: it settles at once, failed, and is let go.
    await manager.resume([{ ...note, id: 'job_a' }])
    await manager.resume([{ ...note, id: 'job_a' }])
    await Promise.resolve()
    expect(claimed).toEqual(['job_a'])
    expect(manager.list()[0]).toMatchObject({ status: 'failed', error: 'missing' })
    expect(released).toEqual(['job_a'])
  })

  // Written back by each later save of this tab, the note of a job another tab had since landed and
  // dropped had the next launch download it again, as « prompt 2 ».
  it('writes one job’s note per save, never another’s', async () => {
    const store = noteStore([
      { ...note, id: 'job_b' },
      { ...note, id: 'job_a' },
    ])
    const handledBySave: (readonly string[])[] = []
    let polled = false
    let reply: (remote: RemoteJob) => void = () => undefined
    const runner: JobRunner = {
      submit: async () => ({ jobId: 'r2', status: 'in-progress', assetIds: [] }),
      poll: () => {
        polled = true
        return new Promise(resolve => (reply = resolve))
      },
      cancel: async () => undefined,
    }
    const manager = createJobManager(
      managerDeps({
        accounts: activeOnly(accountOf(runner, async () => LANDED)),
        persist: async (unfinished, handled) => {
          handledBySave.push(handled)
          await store.persist(unfinished, handled)
        },
      }),
    )
    const { noted } = store
    const statusOf = (id: string) => manager.list().find(job => job.id === id)?.status

    // No key holds its account any more: it settles failed, its note kept for a later launch.
    await manager.resume([{ ...note, id: 'job_a' }])
    expect(statusOf('job_a')).toBe('failed')
    manager.submit({ id: 'model_x' }, 'Model X', {})
    await vi.waitFor(() => expect(polled).toBe(true))
    expect(noted()).toEqual(['job_b', 'job_a', 'job_1'])
    // Another tab takes it, lands it and drops its note.
    await store.persist([], ['job_a'])
    reply({ jobId: 'r2', status: 'success', assetIds: ['out'] })

    await vi.waitFor(() => expect(statusOf('job_1')).toBe('succeeded'))
    // Another tab's note untouched, the one it dropped not written back.
    expect(noted()).toEqual(['job_b'])
    expect(handledBySave).toEqual([['job_a'], ['job_1'], ['job_1'], ['job_1']])
  })
})

describe('a long session', () => {
  // Evicted as it settled, the oldest job left the list the moment it was cancelled.
  it('keeps the job it settles among the finished ones it retains', async () => {
    const { manager, queued } = await crowdedManager()

    await manager.cancel(queued.id)

    const finished = manager.list().filter(job => isFinished(job.status))
    expect(finished).toHaveLength(RETAINED_JOBS)
    expect(finished.find(job => job.id === queued.id)?.status).toBe('cancelled')
  })
})

describe('spending on a generation', () => {
  const accepted: RemoteJob = { jobId: 'r1', status: 'success', assetIds: [] }
  const manager = (
    runner: JobRunner,
    inputs: () => Promise<Record<string, unknown>>,
    onSettled: (status: string) => void,
    maxRetries = 3,
  ) =>
    createJobManager(
      managerDeps({
        accounts: activeOnly(accountOf(runner, async () => [], inputs)),
        maxRetries,
        onProgress: ({ status }) => {
          if (status !== 'queued' && status !== 'running') onSettled(status)
        },
      }),
    )
  const runnerCounting = (submit: JobRunner['submit']): JobRunner => ({
    submit,
    poll: async () => accepted,
    cancel: async () => undefined,
  })

  it('pays for nothing when cancelled while its files were going up', async () => {
    let upload: (body: Record<string, unknown>) => void = () => undefined
    const submit = vi.fn(async () => accepted)
    let settled: (status: string) => void = () => undefined
    const finished = new Promise<string>(resolve => (settled = resolve))
    const jobs = manager(
      runnerCounting(submit),
      () => new Promise(resolve => (upload = resolve)),
      status => settled(status),
    )

    const job = jobs.submit({ id: 'model_x' }, 'Model X', {})
    await jobs.cancel(job.id)
    upload({})

    expect(await finished).toBe('cancelled')
    expect(submit).not.toHaveBeenCalled()
  })

  // Lost after the API accepted it, the same request would be billed a second time.
  it('never sends a generation twice after a lost connection', async () => {
    const submit = vi.fn(async (): Promise<RemoteJob> => {
      throw Object.assign(new Error('gone'), { status: 503 })
    })
    let settled: (status: string) => void = () => undefined
    const finished = new Promise<string>(resolve => (settled = resolve))
    const jobs = manager(
      runnerCounting(submit),
      async () => ({}),
      status => settled(status),
    )

    jobs.submit({ id: 'model_x' }, 'Model X', {})

    expect(await finished).toBe('failed')
    expect(submit).toHaveBeenCalledTimes(1)
  })

  it('asks again where the API refused it for certain, a 429', async () => {
    const submit = vi
      .fn<JobRunner['submit']>()
      .mockRejectedValueOnce(Object.assign(new Error('busy'), { status: 429 }))
      .mockResolvedValue(accepted)
    let settled: (status: string) => void = () => undefined
    const finished = new Promise<string>(resolve => (settled = resolve))
    const jobs = manager(
      runnerCounting(submit),
      async () => ({}),
      status => settled(status),
    )

    jobs.submit({ id: 'model_x' }, 'Model X', {})

    expect(await finished).toBe('succeeded')
    expect(submit).toHaveBeenCalledTimes(2)
  })
})

describe('the clouds', () => {
  // The registry says what a cloud serves, the adapter how to reach it: one list, never two.
  it('has an adapter for every registered cloud', () => {
    for (const id of CLOUD_IDS) expect(adapterOf(id)?.id).toBe(id)
  })
})

describe('the form schema', () => {
  // A model's list of reference pictures is a picture field that takes several.
  it('reads a list of pictures as one repeated picture field', () => {
    const [field] = translateSchema([
      { name: 'referenceImages', type: 'file_array', kind: 'image' },
    ])
    expect(field).toMatchObject({ key: 'referenceImages', kind: 'image', repeated: true })
  })
})

describe('the model registry', () => {
  // StrictMode runs an effect twice: the second ask of a page still on its way must not be sent.
  it('shares a search still in flight with whoever asks the same', async () => {
    const listed: ListRequest[] = []
    const catalog: ModelCatalog = {
      list: async request => {
        listed.push(request)
        const models =
          request.privacy === 'public' ? [{ id: 'flux', capabilities: ['txt2img'] }] : []
        return { models, token: null }
      },
      search: async () => ({ models: [], token: null }),
      retrieve: async () => ({ model: { id: 'flux' } }),
      assetUrls: async () => [],
    }
    const registry = createModelRegistry({
      cloud: 'scenario',
      catalog: () => catalog,
      note: () => undefined,
    })

    const [one, two] = await Promise.all([
      registry.search({ family: 'image' }),
      registry.search({ family: 'image' }),
    ])

    expect(one.items.map(model => model.id)).toEqual(['flux'])
    expect(two).toBe(one)
    // The account's own models, then the public catalogue: one walk, not two.
    expect(listed.map(request => request.privacy)).toEqual(['private', 'public'])
  })
})

describe('the texture models', () => {
  const summary = (capabilities: string[], tags: string[]) => ({
    id: 'model_x',
    name: 'X',
    family: familyOf(capabilities, tags),
    runsOn: 'scenario',
    capabilities,
    tags,
  })

  // Measured on the catalogue: Scenario's current texture models answer the plain capabilities
  // and carry its own `sc:texture`; the ones naming `…_texture` publish no inputs at all.
  it('files a current texture model under Texture and serves its texture operations', () => {
    const current = summary(['txt2img', 'img2img'], ['sc:texture'])
    expect(current.family).toBe('texture')
    expect(matches(current, { family: 'texture', capabilities: ['txt2img_texture'] })).toBe(true)
    expect(matches(current, { family: 'texture', capabilities: ['img2img_texture'] })).toBe(true)
  })

  it('keeps the tools retouching a picture out of the image family', () => {
    for (const tag of ['image-upscale', 'remove-background', 'vectorize']) {
      const tool = summary(['img2img'], [tag])
      expect(tool.family).toBe('retouch')
      expect(matches(tool, { family: 'image' })).toBe(false)
    }
    // The capabilities speak first: what removes a background from a video is a video model.
    expect(familyOf(['video2video'], ['remove-background'])).toBe('video')
  })

  it('serves each retouch by the tag that filed its model, and no other', () => {
    const upscaler = summary(['img2img'], ['image-upscale'])
    expect(matches(upscaler, { family: 'retouch', capabilities: ['upscale'] })).toBe(true)
    expect(matches(upscaler, { family: 'retouch', capabilities: ['cutout'] })).toBe(false)
    expect(matches(upscaler, { family: 'retouch', capabilities: ['vectorize'] })).toBe(false)
  })

  it('offers no model of the retired endpoints, which no form can run', () => {
    const retired = summary(['txt2img', 'txt2img_texture', 'img2img_texture'], ['sc:texture'])
    expect(matches(retired, { family: 'texture', capabilities: ['txt2img_texture'] })).toBe(false)
    expect(matches(retired, {})).toBe(false)
  })
})
