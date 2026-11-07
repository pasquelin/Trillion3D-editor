import { describe, expect, it, vi } from 'vitest'
import type { CloudAsset, CloudAssetType } from '@shared/domain/cloudAsset'
import type { ModelFamily } from '@shared/domain/model'
import { defined } from '@shared/guards'
import type { AssetKind } from '@/model/project'
import { DownloadFailed } from '@/runtime/assetRead'
import { aimAtProject, ProjectChanged } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { openInStore } from '@/testing/project-fixtures'
import { walkEntries, type FileSystem } from '@/vfs/types'
import type { LandableAsset } from './assetLibrary'
import { createLibraryPull, type PullOutcome, type PullWatch } from './libraryPull'

const BYTES = new Uint8Array([1, 2, 3])

/** `words`: what the asset itself says it is (`fileWordsOf`), `null` for an output named by its id. */
function landable(
  id: string,
  type: CloudAssetType,
  remoteType: string,
  kind: AssetKind,
  extension: string,
  words: string | null = `the ${id}`,
): LandableAsset {
  // `as`: the pull reads the id, the name, the type, the metadata type and the generation alone.
  const asset = { id, name: words ?? id, type, remoteType } as CloudAsset
  return {
    asset,
    source: async () => ({
      url: `https://cdn/${id}${extension}`,
      kind,
      extension,
      ...defined({ words: words ?? undefined }),
    }),
  }
}

const NOT_WATCHED: PullWatch = {
  read: () => undefined,
  started: () => true,
  settled: () => undefined,
}

/** The rule the generator files by, written out: the family first, else the file's kind. */
const FOLDERS: Partial<Record<ModelFamily, string>> = {
  texture: 'Materials',
  skybox: 'Skyboxes',
  video: 'Video',
}
const KINDS: Partial<Record<AssetKind, string>> = {
  model: 'Models',
  texture: 'Images',
  audio: 'Audio',
  video: 'Video',
}

/** A project's files, opened in the store as the one the editor shows. */
function opened(): FileSystem {
  const fs = memoryFileSystem({})
  openInStore(fs)
  return fs
}

type Deps = Parameters<typeof createLibraryPull>[0]

/** A pull into a project opened for it, `deps` replacing what a test changes. */
function pullOf(
  assets: readonly LandableAsset[],
  overrides: { held?: Record<string, string> } = {},
  deps: Partial<Deps> = {},
) {
  const fs = opened()
  const aim = aimAtProject()
  const remembered: { assetId: string; path: string }[][] = []
  const download = vi.fn(async (_url: string) => BYTES)
  const pullAssets = createLibraryPull({
    landable: async ids => assets.filter(one => ids.includes(one.asset.id)),
    download,
    folderOf: async (_, kind, family) => (family && FOLDERS[family]) ?? KINDS[kind] ?? '',
    freePath: async (held, path, claimed) => {
      const free = (await held.stat(path)) || claimed.has(path) ? `${path}.again` : path
      claimed.add(free)
      return free
    },
    held: async (_, ids) =>
      new Map(ids.flatMap(id => (overrides.held?.[id] ? [[id, overrides.held[id]]] : []))),
    remember: async (_, landed) => void remembered.push([...landed]),
    note: () => undefined,
    modelName: async modelId => (modelId === 'model_scenario-voxels' ? 'Voxel Crafter 1.0' : null),
    ...deps,
  })
  const pull = (assetIds: readonly string[], watch: PullWatch, folder?: string) =>
    pullAssets(aim, assetIds, watch, folder)
  return { fs, pull, download, remembered }
}

/** Every file and folder of `fs`, by path. */
const entriesOf = async (fs: FileSystem): Promise<string[]> =>
  (await walkEntries(fs, '')).map(entry => entry.path)

const pathOf = (outcomes: readonly PullOutcome[], id: string) => {
  const outcome = outcomes.find(one => one.assetId === id)
  return outcome && 'path' in outcome ? outcome.path : null
}

describe('filing a library asset', () => {
  it('lands each kind where the generator would have', async () => {
    const assets = [
      landable('mesh', 'mesh', 'txt23d', 'model', '.glb'),
      landable('texture', 'image', 'upscale-texture', 'texture', '.png'),
      landable('channel', 'image', 'texture-normal', 'texture', '.png'),
      landable('sky', 'skybox', 'skybox-base-360', 'texture', '.hdr'),
      landable('film', 'video', 'txt2video', 'video', '.mp4'),
      landable('take', 'audio', 'txt2audio', 'audio', '.mp3'),
      landable('photo', 'image', 'txt2img', 'texture', '.jpg'),
    ]
    const { pull } = pullOf(assets)

    const outcomes = await pull(
      assets.map(one => one.asset.id),
      NOT_WATCHED,
    )

    expect(
      Object.fromEntries(outcomes.map(one => [one.assetId, pathOf(outcomes, one.assetId)])),
    ).toEqual({
      mesh: 'Models/the mesh.glb',
      texture: 'Materials/the texture.png',
      channel: 'Materials/the channel.png',
      sky: 'Skyboxes/the sky.hdr',
      film: 'Video/the film.mp4',
      take: 'Audio/the take.mp3',
      photo: 'Images/the photo.jpg',
    })
  })

  it('writes the bytes, and remembers which asset each file holds', async () => {
    const { fs, pull, remembered } = pullOf([landable('a', 'image', 'txt2img', 'texture', '.png')])

    await pull(['a'], NOT_WATCHED)

    expect(await fs.read('Images/the a.png')).toEqual(BYTES)
    expect(remembered).toEqual([[{ assetId: 'a', path: 'Images/the a.png' }]])
  })

  // While its project is the open one: a pull that ends after it left loses no line of the index.
  it('remembers each file as it lands', async () => {
    const { pull, remembered } = pullOf([
      landable('a', 'image', 'txt2img', 'texture', '.png'),
      landable('b', 'audio', 'txt2audio', 'audio', '.mp3'),
    ])

    await pull(['a', 'b'], NOT_WATCHED)

    expect(remembered).toEqual([
      [{ assetId: 'a', path: 'Images/the a.png' }],
      [{ assetId: 'b', path: 'Audio/the b.mp3' }],
    ])
  })

  it('cuts a long prompt on a word, as a generated file is named', async () => {
    const long = `${'word '.repeat(20)}end`
    const { pull } = pullOf([landable('a', 'image', 'txt2img', 'texture', '.png', long)])

    const [outcome] = await pull(['a'], NOT_WATCHED)

    expect(outcome && 'path' in outcome && outcome.path.length).toBeLessThan(80)
  })

  it('never replaces a file: two assets of one name take two paths', async () => {
    const { pull } = pullOf([
      landable('a', 'image', 'txt2img', 'texture', '.png', 'same'),
      landable('b', 'image', 'txt2img', 'texture', '.png', 'same'),
    ])

    const outcomes = await pull(['a', 'b'], NOT_WATCHED)

    expect(pathOf(outcomes, 'a')).toBe('Images/same.png')
    expect(pathOf(outcomes, 'b')).toBe('Images/same.png.again')
  })
})

describe('what a pulled file is called', () => {
  /** An output whose name is its own id: what the API answers for Scenario Voxels. */
  const voxels = (generation?: CloudAsset['generation']) => {
    const one = landable('asset_x', 'mesh', 'txt23d', 'model', '.glb', null)
    return { ...one, asset: { ...one.asset, ...(generation ? { generation } : {}) } }
  }

  it('is named after the model that made it when its name is only its id', async () => {
    const { pull } = pullOf([
      voxels({ modelId: 'model_scenario-voxels', modelLabel: 'model_scenario-voxels', prompt: '' }),
    ])

    const outcomes = await pull(['asset_x'], NOT_WATCHED)

    expect(pathOf(outcomes, 'asset_x')).toBe('Models/Voxel Crafter 1.0.glb')
  })

  it('keeps the id when nothing more readable is known', async () => {
    const { pull } = pullOf([voxels()])

    expect(pathOf(await pull(['asset_x'], NOT_WATCHED), 'asset_x')).toBe('Models/asset_x.glb')
  })

  it('takes its own words before the model: an upload’s name, or its prompt', async () => {
    const one = landable('a', 'image', 'txt2img', 'texture', '.png', 'mossy boulder')
    const { pull } = pullOf([
      {
        ...one,
        asset: {
          ...one.asset,
          generation: { modelId: 'model_scenario-voxels', modelLabel: '', prompt: 'mossy boulder' },
        },
      },
    ])

    expect(pathOf(await pull(['a'], NOT_WATCHED), 'a')).toBe('Images/mossy boulder.png')
  })
})

describe('a pull a gesture pointed at a folder', () => {
  it('lands there, whatever its kind would have named', async () => {
    const { pull } = pullOf([
      landable('a', 'image', 'txt2img', 'texture', '.png'),
      landable('m', 'mesh', 'txt23d', 'model', '.glb'),
    ])

    const outcomes = await pull(['a', 'm'], NOT_WATCHED, 'Props/Crates')

    expect(pathOf(outcomes, 'a')).toBe('Props/Crates/the a.png')
    expect(pathOf(outcomes, 'm')).toBe('Props/Crates/the m.glb')
  })

  it('says where an asset the project holds already is, writing nothing', async () => {
    const { pull, download } = pullOf([landable('a', 'image', 'txt2img', 'texture', '.png')], {
      held: { a: 'Images/mine.png' },
    })

    const outcomes = await pull(['a'], NOT_WATCHED, 'Props')

    expect(outcomes).toEqual([{ assetId: 'a', status: 'held', path: 'Images/mine.png' }])
    expect(download).not.toHaveBeenCalled()
  })
})

describe('a file on its way down', () => {
  it('is fetched from where its source says, under the extension it says', async () => {
    const { pull, download } = pullOf([landable('a', 'mesh', 'uploaded-3d', 'model', '.glb')])

    const outcomes = await pull(['a'], NOT_WATCHED)

    expect(download).toHaveBeenCalledWith('https://cdn/a.glb')
    expect(pathOf(outcomes, 'a')).toBe('Models/the a.glb')
  })

  it("fails with the API's code when its source is refused, a conversion to glb included", async () => {
    const refused = landable('a', 'mesh', 'txt23d', 'model', '.glb')
    const { pull } = pullOf([
      {
        ...refused,
        source: async () => {
          throw Object.assign(new Error('x'), { status: 429 })
        },
      },
    ])

    const [outcome] = await pull(['a'], NOT_WATCHED)

    expect(outcome).toMatchObject({ assetId: 'a', status: 'failed', error: 'rate-limited' })
  })
})

describe('an asset the project already holds', () => {
  it('is not downloaded again, and says where it is', async () => {
    const { pull, download } = pullOf([landable('a', 'image', 'txt2img', 'texture', '.png')], {
      held: { a: 'Images/mine.png' },
    })

    const outcomes = await pull(['a'], NOT_WATCHED)

    expect(outcomes).toEqual([{ assetId: 'a', status: 'held', path: 'Images/mine.png' }])
    expect(download).not.toHaveBeenCalled()
  })

  it('asks for one asset once, however many times it was named', async () => {
    const { pull, download } = pullOf([landable('a', 'image', 'txt2img', 'texture', '.png')])

    await pull(['a', 'a'], NOT_WATCHED)

    expect(download).toHaveBeenCalledTimes(1)
  })
})

describe('when something goes wrong', () => {
  it('lets one failed download leave the others', async () => {
    const { pull, download } = pullOf([
      landable('a', 'image', 'txt2img', 'texture', '.png'),
      landable('b', 'image', 'txt2img', 'texture', '.png'),
    ])
    download.mockRejectedValueOnce(Object.assign(new Error('x'), { status: 500 }))

    const outcomes = await pull(['a', 'b'], NOT_WATCHED)

    expect(outcomes[0]).toMatchObject({ assetId: 'a', status: 'failed', error: 'server' })
    expect(outcomes[1]).toMatchObject({ assetId: 'b', status: 'landed' })
  })

  // What `fetchBytes` throws: the CDN's status, or none when `fetch` got no answer at all.
  it.each([
    // Sent no key, the download's refusal is its link's: never `forbidden`, which blames the key.
    [new DownloadFailed('https://cdn/a.png', 401), 'link-expired'],
    [new DownloadFailed('https://cdn/a.png', 403), 'link-expired'],
    [new DownloadFailed('https://cdn/a.png', 404), 'not-found'],
    [new DownloadFailed('https://cdn/a.png', 410), 'not-found'],
    [new DownloadFailed('https://cdn/a.png', 429), 'rate-limited'],
    [new DownloadFailed('https://cdn/a.png', 503), 'server'],
    [new DownloadFailed('https://cdn/a.png', null, new TypeError('Failed to fetch')), 'network'],
    // A refusal the API words with a status of its own is still the API's, never the disk's.
    [Object.assign(new Error('x'), { status: 422 }), 'unexpected'],
  ])(
    'says a download that failed as the download did, never as the disk: %s',
    async (thrown, error) => {
      const { pull, download } = pullOf([landable('a', 'image', 'txt2img', 'texture', '.png')])
      download.mockRejectedValueOnce(thrown)

      const outcomes = await pull(['a'], NOT_WATCHED)

      expect(outcomes[0]).toMatchObject({ assetId: 'a', status: 'failed', error })
    },
  )

  it('says what it could not find rather than leaving it out', async () => {
    const { pull } = pullOf([])

    const outcomes = await pull(['gone'], NOT_WATCHED)

    expect(outcomes).toEqual([{ assetId: 'gone', status: 'failed', error: 'not-found' }])
  })

  it('reports a refused read for every asset asked', async () => {
    const { pull } = pullOf(
      [],
      {},
      {
        landable: async () => {
          throw Object.assign(new Error('x'), { status: 401 })
        },
      },
    )

    const outcomes = await pull(['a', 'b'], NOT_WATCHED)

    expect(outcomes.map(one => one.status === 'failed' && one.error)).toEqual([
      'invalid-credentials',
      'invalid-credentials',
    ])
  })

  describe('once the project changed', () => {
    type Moment = 'download' | 'name' | 'folder'
    const MOMENTS: Moment[] = ['download', 'name', 'folder']

    /**
     * A pull of `a` (named by the model that made it) and `b`, whose project another replaces at
     * `when` of `a`; answers the outcomes, both projects and what was remembered, to read after.
     */
    async function pullAcross(when: Moment) {
      const next = memoryFileSystem({})
      const leave = () => openInStore(next, 'next')
      const made = landable('a', 'mesh', 'txt23d', 'model', '.glb', null)
      const named = {
        ...made,
        asset: { ...made.asset, generation: { modelId: 'm', modelLabel: '', prompt: '' } },
      }
      const download = vi.fn(async (url: string) => {
        if (when === 'download' && url.includes('/a')) leave()
        return BYTES
      })
      const { fs, pull, remembered } = pullOf(
        [named, landable('b', 'image', 'txt2img', 'texture', '.png')],
        {},
        {
          download,
          modelName: async () => {
            if (when === 'name') leave()
            return 'Voxel Crafter 1.0'
          },
          // As `folderFor` does, the folder is laid in the files it is handed.
          folderOf: async (out, kind) => {
            if (when === 'folder') leave()
            const folder = KINDS[kind] ?? ''
            await out.mkdir(folder)
            return folder
          },
        },
      )
      const outcomes = await pull(['a', 'b'], NOT_WATCHED)
      return { outcomes, first: fs, next, remembered, download }
    }

    it.each(MOMENTS)(
      'writes nothing into either project when it changes during the %s',
      async when => {
        const { outcomes, first, next, remembered } = await pullAcross(when)

        expect(outcomes).toEqual([
          { assetId: 'a', status: 'stopped', projectChanged: true },
          { assetId: 'b', status: 'stopped', projectChanged: true },
        ])
        // The folder was laid while the project was open, before the name was asked.
        expect(await entriesOf(first)).toEqual(when === 'name' ? ['Models'] : [])
        expect(await entriesOf(next)).toEqual([])
        expect(remembered).toEqual([])
      },
    )

    it('downloads none of the rest, stopping each the same way', async () => {
      const { download } = await pullAcross('download')

      expect(download).toHaveBeenCalledTimes(1)
    })

    it('settles every asset left when the project closes, and remembers what landed before', async () => {
      const { fs, pull, remembered } = pullOf(
        [
          landable('a', 'image', 'txt2img', 'texture', '.png'),
          landable('b', 'image', 'txt2img', 'texture', '.png'),
          landable('c', 'image', 'txt2img', 'texture', '.png'),
        ],
        {},
        {
          download: async url => {
            // The project closes while the second file comes down.
            if (url.includes('/b')) openInStore(null)
            return BYTES
          },
        },
      )

      const outcomes = await pull(['a', 'b', 'c'], NOT_WATCHED)

      expect(outcomes).toEqual([
        { assetId: 'a', status: 'landed', path: 'Images/the a.png' },
        { assetId: 'b', status: 'stopped', projectChanged: true },
        { assetId: 'c', status: 'stopped', projectChanged: true },
      ])
      expect(remembered).toEqual([[{ assetId: 'a', path: 'Images/the a.png' }]])
      expect(await fs.stat('Images/the b.png')).toBeNull()
    })

    it('lands in its project closed and opened again during a download', async () => {
      const { fs, pull, remembered } = pullOf(
        [landable('a', 'image', 'txt2img', 'texture', '.png')],
        {},
        {
          download: async () => {
            openInStore(null)
            // A new opening, its own files object over the same files: Open Recent on it.
            openInStore({ ...fs })
            return BYTES
          },
        },
      )

      const outcomes = await pull(['a'], NOT_WATCHED)

      expect(outcomes).toEqual([{ assetId: 'a', status: 'landed', path: 'Images/the a.png' }])
      expect(await fs.read('Images/the a.png')).toEqual(BYTES)
      expect(remembered).toEqual([[{ assetId: 'a', path: 'Images/the a.png' }]])
    })

    it('never says landed a file whose line of the index was refused', async () => {
      const { pull } = pullOf(
        [landable('a', 'image', 'txt2img', 'texture', '.png')],
        {},
        {
          remember: async () => {
            throw new ProjectChanged()
          },
        },
      )

      const outcomes = await pull(['a'], NOT_WATCHED)

      expect(outcomes).toEqual([{ assetId: 'a', status: 'stopped', projectChanged: true }])
    })

    it('reads and writes nothing once its project left before its turn', async () => {
      const { fs, pull, download } = pullOf([landable('a', 'image', 'txt2img', 'texture', '.png')])
      const next = memoryFileSystem({})
      openInStore(next, 'next')

      const outcomes = await pull(['a'], NOT_WATCHED)

      expect(outcomes).toEqual([{ assetId: 'a', status: 'stopped', projectChanged: true }])
      expect(download).not.toHaveBeenCalled()
      expect(await entriesOf(fs)).toEqual([])
      expect(await entriesOf(next)).toEqual([])
    })
  })

  it('leaves out a row stopped while it waited', async () => {
    const { pull, download } = pullOf([landable('a', 'image', 'txt2img', 'texture', '.png')])

    const outcomes = await pull(['a'], { ...NOT_WATCHED, started: () => false })

    expect(outcomes).toEqual([{ assetId: 'a', status: 'stopped' }])
    expect(download).not.toHaveBeenCalled()
  })
})

describe('who follows a pull along', () => {
  it('is told the names before the first download, then each outcome', async () => {
    const heard: string[] = []
    const { pull } = pullOf([landable('a', 'image', 'txt2img', 'texture', '.png')])

    await pull(['a'], {
      read: assets => heard.push(`read ${assets.map(one => one.name).join()}`),
      started: id => {
        heard.push(`started ${id}`)
        return true
      },
      settled: outcome => heard.push(`${outcome.assetId} ${outcome.status}`),
    })

    expect(heard).toEqual(['read the a', 'started a', 'a landed'])
  })
})
