// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderHook, waitFor } from '@/testing/library-fixtures'
import { PAGE } from '@/features/export/layout'
import { indexHtml } from '@/features/export/page'
import { usePlayGame } from '@/features/play/usePlayGame'
import { emptyDataTable } from '@/model/dataTable'
import { readDocument } from '@/model/documentNames'
import { createActor, emptyLevel } from '@/model/factory'
import { parseLevel, type Level } from '@/model/level'
import { Project, PROJECT_FILE } from '@/model/project'
import { emptySequence } from '@/model/sequence'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { webGpu, webGpuLackingWgsl } from '@/testing/webGpu-fixtures'
import en from '@/i18n/en/export.json'
import { useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import type { GameOptions } from './contract'
import { gameSettings } from './gameSettings'

/**
 * Play mode and the exported player start the same game: for one project, `createGame` hears the
 * same manifest and the same level from both, so no Project Settings field reaches one and not
 * the other — as Project Settings › Engine once missed every exported game.
 */

/** What `createGame` was handed, by play mode then by the player. */
const started = vi.hoisted(() => {
  const held: { options: GameOptions[] } = { options: [] }
  return held
})

vi.mock('./game', () => ({
  createGame: (options: GameOptions) => {
    started.options.push(options)
    return { ready: Promise.resolve(), dispose: () => {} }
  },
}))
/** How many times the engine's film camera was asked for (`loadFilmCamera`). */
const cine = vi.hoisted(() => ({ asked: 0 }))
// The engine's own test of WebGPU answers for the engine loaded.
vi.mock('@/engine/loadEngine', async () => {
  const { engineAskingWebGpu } = await import('@/testing/webGpu-fixtures')
  return {
    loadEngine: async () => engineAskingWebGpu,
    loadFilmCamera: async () => void (cine.asked += 1),
  }
})

const PROJECT = Project.parse({
  format: 't3d-project',
  version: 1,
  id: 'parity',
  name: 'Parity',
  description: '',
  startLevel: 'Scenes/Main.scene.json',
  created: 1,
  template: 'blank',
  engine: {
    values: { colorSaturationMaster: 0, exposureBias: 2 },
    quality: { preset: 'medium', groups: { shadows: 'low' }, resolution: { mode: 'native' } },
    physics: { step: 1 / 120, gpuDebris: true, timeScale: 0.5 },
  },
  audio: { groups: { music: { volume: 0.25 } } },
  compiler: { simplify: true },
  editor: { autosaveSeconds: 30 },
})

function level(): Level {
  const parsed = parseLevel(JSON.parse(JSON.stringify(emptyLevel('Main'))))
  if (!parsed.ok) throw new Error(parsed.error)
  return {
    ...parsed.level,
    settings: { ...parsed.level.settings, engine: { values: { exposureBias: 3 } } },
  }
}

/** The exported game's page, its manifest and its start level, as `buildGame` writes them, in a
 *  browser whose WebGPU is `gpu`. */
function serveGame(files: Record<string, unknown>, gpu: object = webGpu()) {
  const page = new DOMParser().parseFromString(indexHtml(PROJECT.name, 'en'), 'text/html')
  document.body.replaceChildren(...page.body.children)
  vi.stubGlobal('fetch', async (url: string) => {
    const path = decodeURIComponent(new URL(url).pathname.replace(/^.*?\/game\//, ''))
    return path in files
      ? new Response(JSON.stringify(files[path]))
      : new Response(null, { status: 404 })
  })
  Object.defineProperty(navigator, 'gpu', {
    configurable: true,
    value: gpu,
  })
}

afterEach(() => {
  vi.unstubAllGlobals()
  started.options = []
})

describe('the exported player', () => {
  it('starts the game with what Play starts it with, Project Settings › Engine included', async () => {
    const scene = level()
    useProjectStore.setState({ project: PROJECT })
    useLevelStore.setState({ level: scene })
    const canvas = { current: document.createElement('canvas') }
    const overlay = { current: document.createElement('div') }
    const play = renderHook(() => usePlayGame(canvas, overlay))
    await waitFor(() => expect(started.options).toHaveLength(1))
    play.unmount()

    serveGame({ 'project.json': PROJECT, [PROJECT.startLevel]: scene })
    await import('./player')
    expect(started.options).toHaveLength(2)

    const [fromPlay, fromPlayer] = started.options
    expect(fromPlayer.project).toEqual(fromPlay.project)
    expect(fromPlayer.level).toEqual(fromPlay.level)
    const settings = gameSettings(fromPlayer.project, fromPlayer.level)
    expect(settings).toEqual(gameSettings(fromPlay.project, fromPlay.level))
    expect(settings.world).toMatchObject({
      colorSaturationMaster: 0,
      exposureBias: 3,
      quality: { preset: 'medium', groups: { shadows: 'low' } },
      physics: { step: 1 / 120, gpuDebris: true },
    })
    // The live ones are written on the world as it is made (`noteEngineSettings`).
    expect(settings.engine.physics).toMatchObject({ timeScale: 0.5 })
    expect(settings.audio).toEqual(PROJECT.audio)
  })
})

describe('the film camera of a game that plays its animation', () => {
  // One place decides the wait: the game, at each scene it enters, by the modules then
  // (`createGame`, game.test.ts). Play mode and the player waited for it besides, a second
  // time and by the word of the project as it began.
  it('is left to the game: neither Play nor the exported player asks for it', async () => {
    vi.resetModules()
    cine.asked = 0
    useProjectStore.setState({ project: PROJECT })
    useLevelStore.setState({ level: level() })
    const canvas = { current: document.createElement('canvas') }
    const overlay = { current: document.createElement('div') }
    const play = renderHook(() => usePlayGame(canvas, overlay))
    await waitFor(() => expect(started.options).toHaveLength(1))
    play.unmount()

    serveGame({ 'project.json': PROJECT, [PROJECT.startLevel]: level() })
    await import('./player')
    await waitFor(() => expect(started.options).toHaveLength(2))

    expect(cine.asked).toBe(0)
  })
})

describe('a game exported from a project saved under earlier names', () => {
  // The export carries the files as they were saved (`buildGame`): a scene saved before the
  // rename and never saved since holds its earlier names, which the editor reads under the new
  // ones (`readDocument`). The game reads them so too, and plays what the editor opened.
  it('reads its manifest and its scene as the editor opens them', async () => {
    vi.resetModules()
    const current = level()
    const arm: unknown = {
      ...JSON.parse(JSON.stringify(createActor('armCamera'))),
      kind: 'springArm',
    }
    const savedScene = {
      ...JSON.parse(JSON.stringify(current)),
      actors: [...current.actors, arm],
      settings: {
        ...current.settings,
        player: { pawn: 'Pawns/Hero.pawn.json' },
        engine: { values: { bloomScreenPercentage: 50 } },
      },
    }
    const savedManifest = {
      ...PROJECT,
      engine: { ...PROJECT.engine, values: { contactShadowBendMaxLights: 4 } },
      game: { player: { pawn: 'Pawns/Hero.pawn.json' } },
      modules: { worldPartition: false },
    }
    const fs = memoryFileSystem({
      [PROJECT_FILE]: JSON.stringify(savedManifest),
      [PROJECT.startLevel]: JSON.stringify(savedScene),
    })
    const project = Project.parse(await readDocument(fs, PROJECT_FILE))
    const opened = parseLevel(await readDocument(fs, PROJECT.startLevel))
    if (!opened.ok) throw new Error(opened.error)

    serveGame({ 'project.json': savedManifest, [PROJECT.startLevel]: savedScene })
    await import('./player')
    await waitFor(() => expect(started.options).toHaveLength(1))

    const [fromPlayer] = started.options
    expect(fromPlayer.project).toEqual(project)
    expect(fromPlayer.level).toEqual(opened.level)
    expect(project).toMatchObject({
      game: { player: { avatar: 'Pawns/Hero.pawn.json' } },
      engine: { values: { contactShadowMaxLights: 4 } },
      modules: { worldGrid: false },
    })
    expect(opened.level.actors.at(-1)).toMatchObject({ kind: 'armCamera' })
    expect(opened.level.settings).toMatchObject({
      player: { avatar: 'Pawns/Hero.pawn.json' },
      engine: { values: { bloomResolutionShare: 50 } },
    })
  })

  // The game handed every other document as it was saved: its schema met the earlier names raw.
  it('reads every other document as the editor does, what its user wrote as it was', async () => {
    vi.resetModules()
    const layer = { format: 'trillion3d.hlodLayer', version: 1, builder: 'merge' }
    const track = {
      id: 't',
      property: 'field',
      target: 'object',
      field: 'renderCustomDepth',
      type: 'bool',
      channels: [{ keys: [] }],
    }
    const intro = {
      ...emptySequence('custom', null),
      bindings: [{ id: 'b', actorId: 'crate', name: 'Crate', tracks: [track] }],
    }
    const loot = emptyDataTable(
      [{ name: 'pawn', type: 'text', default: '' }],
      [{ name: 'Hero', values: { pawn: 'springArm' } }],
    )
    serveGame({
      'project.json': PROJECT,
      [PROJECT.startLevel]: level(),
      'HLOD/Far.hlod.json': { ...layer, allowAssemblies: true },
      'Sequences/Intro.seq.json': intro,
      'Data/Loot.table.json': loot,
    })
    await import('./player')
    await waitFor(() => expect(started.options).toHaveLength(1))

    const [game] = started.options
    expect(await game.assets.read('HLOD/Far.hlod.json')).toEqual({
      ...layer,
      allowMeshAssemblies: true,
    })
    expect(await game.sequences?.read('Sequences/Intro.seq.json')).toMatchObject({
      bindings: [{ tracks: [{ field: 'renderMarkedDepth' }] }],
    })
    expect(await game.dataTables?.read('Data/Loot.table.json')).toEqual(loot)
  })
})

describe('the exported player in a browser whose WebGPU the engine cannot draw with', () => {
  // WebGPU offered and an adapter granted, but a shader language the engine's programs need more
  // of: the player said yes, and the engine's refusal came out as a failure with no word of WebGPU.
  it('says the game needs WebGPU, and starts nothing', async () => {
    vi.resetModules()
    serveGame({ 'project.json': PROJECT, [PROJECT.startLevel]: level() }, webGpuLackingWgsl())
    await import('./player')

    const loader = document.getElementById(PAGE.loader)
    expect(loader?.querySelector('h1')?.textContent).toBe(en.export.player.noWebGpuTitle)
    expect(document.getElementById(PAGE.message)?.textContent).toBe(en.export.player.noWebGpu)
    expect(started.options).toEqual([])
  })

  // The engine's test throwing — its adapter request rejecting —: the player showed the raw error.
  it('says the game needs WebGPU when the engine cannot even be asked', async () => {
    vi.resetModules()
    const gpu = webGpu()
    const rejecting = {
      ...gpu,
      requestAdapter: async () => {
        throw new Error('the GPU process restarted')
      },
    }
    serveGame({ 'project.json': PROJECT, [PROJECT.startLevel]: level() }, rejecting)
    await import('./player')

    const loader = document.getElementById(PAGE.loader)
    expect(loader?.querySelector('h1')?.textContent).toBe(en.export.player.noWebGpuTitle)
    expect(document.getElementById(PAGE.message)?.textContent).toBe(en.export.player.noWebGpu)
    expect(started.options).toEqual([])
  })

  // Its start scene unreadable too: the file's error came first, read beside the engine's answer.
  it('says so first, before a game file it cannot read', async () => {
    vi.resetModules()
    serveGame({ 'project.json': PROJECT }, webGpuLackingWgsl())
    await import('./player')

    const loader = document.getElementById(PAGE.loader)
    expect(loader?.querySelector('h1')?.textContent).toBe(en.export.player.noWebGpuTitle)
    expect(document.getElementById(PAGE.message)?.textContent).toBe(en.export.player.noWebGpu)
  })
})
