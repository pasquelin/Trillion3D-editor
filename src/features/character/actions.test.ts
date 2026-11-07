// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { registerActions, runAction } from '@/core/actions/registry'
import { useViewportClips } from '@/features/animation/viewportClips'
import { addActors } from '@/model/edits'
import { createActor, emptyLevel } from '@/model/factory'
import type { ActorOf } from '@/model/level'
import { openLevel, undoLevel, useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { useEditorStore } from '@/stores/editor'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { writeMotion } from '@/runtime/animation/motionGlb'
import { libraryWalk } from '@/runtime/animation/motion-fixtures'
import type { FileSystem } from '@/vfs/types'
import { CHARACTER_ACTIONS } from './actions'

const HERO = 'Models/Hero/native/full/manifest.json'
const LIBRARY = ['Idle', 'Jump', 'TurnLeft']
let fs: FileSystem
let id = ''

const ok = async (name: string, input: unknown) => {
  const result = await runAction(name, input)
  if (!result.ok) throw new Error(result.error)
  return result.data
}

const model = (): ActorOf<'model'> => {
  const actor = useLevelStore.getState().level?.actors.find(one => one.id === id)
  if (actor?.kind !== 'model') throw new Error('the model actor is in the level')
  return actor
}

beforeAll(() => registerActions(CHARACTER_ACTIONS))

beforeEach(() => {
  fs = memoryFileSystem()
  useProjectStore.setState({ fs })
  const hero = { ...createActor('model', { name: 'Hero' }), source: HERO }
  id = hero.id
  openLevel('Scenes/Main.scene.json', addActors(emptyLevel('Main'), [hero]))
  // What the viewport read off the loaded model: its own clips.
  useViewportClips.setState({ byActor: { [id]: [{ name: 'Jump', duration: 1 }] } })
  const walk = writeMotion(libraryWalk())
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string | URL) => {
      const path = String(url)
      if (path.endsWith('/files.json')) return new Response(JSON.stringify(LIBRARY))
      return new Response(walk.slice().buffer)
    }),
  )
})

afterEach(() => vi.unstubAllGlobals())

describe("a model actor's animation", () => {
  it('plays one clip of its own, looping, at a rate, from a position — one undo step', async () => {
    await ok('model.setAnimation', { id, clip: 'Jump', loop: false, playRate: 2, start: 0.25 })
    expect(model().animation).toEqual({
      mode: 'asset',
      clip: 'Jump',
      loop: false,
      playRate: 2,
      start: 0.25,
    })
    undoLevel()
    expect(model().animation).toBeUndefined()
  })

  it('copies a library clip it does not ship into the project, its notifies following', async () => {
    const result = await ok('model.setAnimation', {
      id,
      clip: 'TurnLeft',
      notifies: [{ clip: 'TurnLeft', at: 0.5, name: 'Footstep' }],
    })
    expect(result).toMatchObject({
      animation: {
        clip: 'Animations/TurnLeft.glb',
        notifies: [{ clip: 'Animations/TurnLeft.glb', at: 0.5, name: 'Footstep' }],
      },
    })
    expect(await fs.stat('Animations/TurnLeft.glb')).not.toBeNull()
  })

  it('keeps its own clip of a library name: Hero ships its Jump', async () => {
    await ok('model.setAnimation', { id, clip: 'Jump' })
    expect(model().animation?.clip).toBe('Jump')
    expect(await fs.stat('Animations/Jump.glb')).toBeNull()
  })

  it('plays a graph, and gives the clip back with null', async () => {
    await ok('model.setAnimation', { id, clip: 'Jump' })
    await ok('model.setAnimation', { id, graph: 'Animations/character.anim.json' })
    expect(model().animation?.mode).toBe('graph')
    expect(model().animator).toEqual({ graph: 'Animations/character.anim.json', body: '' })
    await ok('model.setAnimation', { id, mode: 'asset', clip: null })
    expect(model().animation).toEqual({ mode: 'asset' })
  })

  it('refuses an actor that is not a model', async () => {
    const level = useLevelStore.getState().level
    if (!level) throw new Error('a level is open')
    const box = createActor('mesh', { shape: 'box' })
    openLevel('Scenes/Main.scene.json', addActors(level, [box]))
    const result = await runAction('model.setAnimation', { id: box.id, clip: 'Jump' })
    expect(result.ok).toBe(false)
  })

  it('lists its own clips, the project motions and the library', async () => {
    await ok('animation.importLibraryClip', { name: 'Idle' })
    expect(await ok('model.listClips', { id })).toMatchObject({
      own: [{ name: 'Jump', duration: 1 }],
      project: ['Animations/Idle.glb'],
      library: LIBRARY,
      mode: 'asset',
    })
  })
})

describe("the viewport's Realtime", () => {
  it('turns the live animation of the view off and on', async () => {
    await ok('viewport.setRealtime', { on: false })
    expect(useEditorStore.getState().realtime).toBe(false)
    await ok('viewport.setRealtime', { on: true })
    expect(useEditorStore.getState().realtime).toBe(true)
  })
})
