// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EngineObjectClass } from '@/engine/engineSchema'
import type { Project } from '@/model/project'
import { dataTableTemplate } from '@/model/dataTableTemplates'
import { createGameData, loadGameData } from '@/runtime/gameData'
import { i18n } from '@/i18n/i18n'
import { clearLog, useLogStore } from '@/stores/editor'
import { useProjectStore } from '@/stores/project'
import { projectOfModules } from '@/testing/project-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { zipFiles } from '@/features/content/zip'
import { decoder } from '@/vfs/types'
import { buildGame } from './buildGame'
import { DOCUMENT_INDEXES } from './layout'

vi.mock('@/features/character/exportClips', () => ({ libraryClipsFor: async () => [] }))

/** The engine's schema as `loadEngineSchema` takes it: its classes, its compiler, its modules. */
const SCHEMA = JSON.stringify({
  families: [],
  world: {},
  objects: Object.fromEntries(EngineObjectClass.options.map(name => [name, {}])),
  compiler: { properties: {} },
  modules: ['sky', 'stats', 'physics'].map(name => ({
    name,
    summary: '',
    requires: [],
    parts: [],
    enabledByDefault: false,
  })),
})

/**
 * The editor's runtime folders as empty lists, the engine's schema, no file only modules ask, and
 * every font as one byte.
 */
const served = async (url: string | URL | Request) => {
  const path = String(url)
  if (path.endsWith('files.json')) return new Response('[]')
  if (path.endsWith('engine/modules.json')) return new Response('{}')
  if (path.endsWith('engine/schema.json')) return new Response(SCHEMA)
  return new Response(new Uint8Array(1))
}

describe('buildGame', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn(served))
    useProjectStore.setState({
      // `as`: the build reads only the name of the project in memory.
      project: { name: 'Test' } as Project,
      fs: memoryFileSystem({
        '.project.json': '{}',
        'Scripts/Spin.js': 'export default { onUpdate() {} }',
        'Scripts/Move.ts': 'export default { onUpdate(): void {} }',
        'Scripts/game.d.ts': 'declare const x: number',
        'Images/brick.png': 'png',
        '.ai/brick regenerate.png': 'png',
      }),
    })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('carries what a level hangs: the sky, the file its relative link names, a video', async () => {
    const sky = JSON.stringify({
      asset: { version: '2.0' },
      nodes: [{ name: 'Horizon', extras: { aidesktopstudio: { source: '../Images/dusk.png' } } }],
    })
    useProjectStore.setState({
      fs: memoryFileSystem({
        '.project.json': '{}',
        'Scenes/Main.scene.json': JSON.stringify({ settings: { skybox: 'Skyboxes/Dusk.gltf' } }),
        'Scenes/Film.scene.json': JSON.stringify({ settings: { skybox: 'Video/sea.mp4' } }),
        'Skyboxes/Dusk.gltf': sky,
        'Images/dusk.png': 'png',
        'Video/sea.mp4': 'mp4',
        'Video/sea.webm': 'webm',
      }),
    })
    const { files } = await buildGame()
    expect(decoder.decode(files.get('game/Skyboxes/Dusk.gltf'))).toBe(sky)
    expect(decoder.decode(files.get('game/Images/dusk.png'))).toBe('png')
    expect(decoder.decode(files.get('game/Video/sea.mp4'))).toBe('mp4')
    expect(decoder.decode(files.get('game/Video/sea.webm'))).toBe('webm')
  })

  it('compiles a .js script to where the player loads it, as a .ts one', async () => {
    const build = await buildGame()
    expect([...build.scripts].sort()).toEqual(['Scripts/Move.ts', 'Scripts/Spin.js'])
    expect(build.files.has('game/scripts/Scripts/Spin.js')).toBe(true)
    expect(build.files.has('game/scripts/Scripts/Move.js')).toBe(true)
    expect(build.files.has('game/Scripts/Spin.js')).toBe(false)
  })

  it('ships content as it is and leaves declaration files and the AI inputs out', async () => {
    const build = await buildGame()
    expect(build.files.has('game/Images/brick.png')).toBe(true)
    expect([...build.files.keys()].some(path => path.endsWith('game.d.ts'))).toBe(false)
    expect([...build.files.keys()].some(path => path.includes('.ai/'))).toBe(false)
  })
})

describe('a game’s data in the export', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn(served))
    useProjectStore.setState({
      // `as`: the build reads only the name of the project in memory.
      project: { name: 'Test' } as Project,
      roles: { data: 'Tables' },
      fs: memoryFileSystem({
        '.project.json': '{}',
        'Tables/Items.table.json': JSON.stringify(dataTableTemplate('items')),
        'Other/Enemies.table.json': JSON.stringify(dataTableTemplate('enemies')),
        'Tables/config.json': '{ "speed": 3 }',
        'Tables/sub/deep.json': '[1, 2]',
        'Scripts/tsconfig.json': '{}',
      }),
    })
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    useProjectStore.setState({ roles: {} })
  })

  /** A source reading what the export wrote, as the player's `listedDocuments` does. */
  const fromBuild = (files: Map<string, Uint8Array>, index: string) => {
    const text = (path: string) => {
      const bytes = files.get(`game/${path}`)
      if (!bytes) throw new Error(`the export has no game/${path}`)
      return decoder.decode(bytes)
    }
    return {
      list: async (): Promise<string[]> => JSON.parse(text(index)),
      read: async (path: string): Promise<unknown> => JSON.parse(text(path)),
    }
  }

  it('lists every data table, wherever it stands', async () => {
    const { files } = await buildGame()
    expect(
      JSON.parse(decoder.decode(files.get(`game/${DOCUMENT_INDEXES.dataTable}`))).sort(),
    ).toEqual(['Other/Enemies.table.json', 'Tables/Items.table.json'])
  })

  it('lists the plain JSON files of the data role only, by its marked folder', async () => {
    const { files } = await buildGame()
    expect(JSON.parse(decoder.decode(files.get(`game/${DOCUMENT_INDEXES.data}`))).sort()).toEqual([
      'Tables/config.json',
      'Tables/sub/deep.json',
    ])
  })

  it('reads in the exported game as in the editor', async () => {
    const { files } = await buildGame()
    const data = createGameData(
      await loadGameData(
        fromBuild(files, DOCUMENT_INDEXES.dataTable),
        fromBuild(files, DOCUMENT_INDEXES.data),
        text => {
          throw new Error(text)
        },
      ),
    )
    expect(data.table('Items')?.row('Sword')?.Price).toBe(120)
    expect(data.table('Other/Enemies.table.json')?.keys()).toContain('Dragon')
    expect(data.json('config')).toEqual({ speed: 3 })
  })
})

describe('the engine in the export of a project that switched a module off', () => {
  /** The engine's build: its module, a part the physics and the stats share, the physics' own. */
  const ENGINE_FILES = [
    'engine.js',
    'chunk-shared-A.js',
    'chunk-session-B.js',
    'chunk-session-B.js.map',
    'physicsWorker.js',
    'joltPhysics.wasm',
  ]
  const MODULE_FILES = {
    'chunk-shared-A.js': ['physics', 'stats'],
    'chunk-session-B.js': ['physics'],
    'physicsWorker.js': ['physics'],
    'joltPhysics.wasm': ['physics'],
  }
  const engineServed = async (url: string | URL | Request) => {
    const path = String(url)
    if (path.endsWith('engine/files.json')) return new Response(JSON.stringify(ENGINE_FILES))
    if (path.endsWith('engine/modules.json')) return new Response(JSON.stringify(MODULE_FILES))
    return served(url)
  }
  /** The manifest of a project switching `modules` off, as `.project.json` holds it. */
  const manifestOf = (modules: Project['modules']) => JSON.stringify(modules ? { modules } : {})
  const exported = async (modules: Project['modules']) => {
    useProjectStore.setState({
      project: projectOfModules(modules ?? {}, { name: 'Test' }),
      fs: memoryFileSystem({ '.project.json': manifestOf(modules) }),
    })
    const { files } = await buildGame()
    return [...files.keys()].filter(path => path.startsWith('engine/')).sort()
  }
  beforeEach(() => vi.stubGlobal('fetch', vi.fn(engineServed)))
  afterEach(() => vi.unstubAllGlobals())

  // An agent, or Edit › Modules, switches the physics back on while the export reads the engine:
  // the game's manifest and the engine's files it carries still say the same.
  it('carries the manifest its engine’s files follow, a switch made meanwhile aside', async () => {
    const disk = memoryFileSystem({ '.project.json': manifestOf({ physics: false }) })
    useProjectStore.setState({
      project: projectOfModules({ physics: false }, { name: 'Test' }),
      fs: disk,
    })
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL | Request) => {
        if (String(url).endsWith('engine/files.json')) {
          await disk.write('.project.json', manifestOf(undefined))
          useProjectStore.setState({ project: projectOfModules({}, { name: 'Test' }) })
        }
        return engineServed(url)
      }),
    )
    const { files } = await buildGame()
    const manifest: Pick<Project, 'modules'> = JSON.parse(
      decoder.decode(files.get('game/project.json')),
    )
    expect(files.has('engine/physicsWorker.js')).toBe(manifest.modules?.physics !== false)
  })

  it('carries every file of the engine while the project switches nothing off', async () => {
    expect(await exported(undefined)).toEqual([
      'engine/chunk-session-B.js',
      'engine/chunk-shared-A.js',
      'engine/engine.js',
      'engine/joltPhysics.wasm',
      'engine/physicsWorker.js',
      'engine/schema.json',
    ])
  })

  it('leaves out what only the physics asks, the part the stats share kept', async () => {
    expect(await exported({ physics: false })).toEqual([
      'engine/chunk-shared-A.js',
      'engine/engine.js',
      'engine/schema.json',
    ])
  })

  // A manifest saved before the module took its name, which the game reads under its new one
  // (`player.ts`): the export reads it so, and the game asks none of the files it leaves home.
  it('leaves out what a module switched off under its earlier name asks', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL | Request) => {
        const path = String(url)
        if (path.endsWith('engine/files.json'))
          return new Response(JSON.stringify([...ENGINE_FILES, 'worldGrid.js']))
        if (path.endsWith('engine/modules.json'))
          return new Response(JSON.stringify({ ...MODULE_FILES, 'worldGrid.js': ['worldGrid'] }))
        return served(url)
      }),
    )
    useProjectStore.setState({
      project: projectOfModules({ worldGrid: false }, { name: 'Test' }),
      fs: memoryFileSystem({ '.project.json': manifestOf({ worldPartition: false }) }),
    })
    const { files } = await buildGame()
    expect(files.has('engine/worldGrid.js')).toBe(false)
    expect(files.has('engine/physicsWorker.js')).toBe(true)
  })

  // An engine built before its list, served by a dev server that answers its page for a file it
  // does not hold: the game runs with the whole engine, so it is exported whole, never refused.
  it('carries the whole engine where its list of module files cannot be read, and says so', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL | Request) =>
        String(url).endsWith('engine/modules.json')
          ? new Response('<!doctype html><html></html>')
          : engineServed(url),
      ),
    )
    clearLog()
    useProjectStore.setState({
      project: projectOfModules({ physics: false }, { name: 'Test' }),
      fs: memoryFileSystem({ '.project.json': manifestOf({ physics: false }) }),
    })
    const { files, notes } = await buildGame()
    expect([...files.keys()].filter(path => path.startsWith('engine/')).sort()).toEqual([
      'engine/chunk-session-B.js',
      'engine/chunk-shared-A.js',
      'engine/engine.js',
      'engine/joltPhysics.wasm',
      'engine/physicsWorker.js',
      'engine/schema.json',
    ])
    expect(notes).toEqual([expect.stringContaining('engine/modules.json')])
    expect(useLogStore.getState().entries.map(entry => entry.text)).toContain(
      i18n.t('export.engineWhole'),
    )
  })
})

describe('the game’s zip', () => {
  it('stores what is compressed already, the engine’s wasm with it, as it is', async () => {
    const zipped = await zipFiles(new Map([['engine/engine.wasm', new Uint8Array(4096)]]))
    // The first local header's compression method, at its byte 8: 0 stored, 8 deflated.
    expect(new DataView(zipped.buffer, zipped.byteOffset).getUint16(8, true)).toBe(0)
  })
})
