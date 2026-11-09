// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Project } from '@/model/project'
import { dataTableTemplate } from '@/model/dataTableTemplates'
import { createGameData, loadGameData } from '@/runtime/gameData'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { zipFiles } from '@/features/content/zip'
import { decoder } from '@/vfs/types'
import { buildGame } from './buildGame'
import { DOCUMENT_INDEXES } from './layout'

vi.mock('@/features/character/exportClips', () => ({ libraryClipsFor: async () => [] }))

/** The editor's runtime folders as empty lists, and every font as one byte. */
const served = async (url: string | URL | Request) =>
  String(url).endsWith('files.json') ? new Response('[]') : new Response(new Uint8Array(1))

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

describe('the game’s zip', () => {
  it('stores what is compressed already, the engine’s wasm with it, as it is', async () => {
    const zipped = await zipFiles(new Map([['engine/engine.wasm', new Uint8Array(4096)]]))
    // The first local header's compression method, at its byte 8: 0 stored, 8 deflated.
    expect(new DataView(zipped.buffer, zipped.byteOffset).getUint16(8, true)).toBe(0)
  })
})
