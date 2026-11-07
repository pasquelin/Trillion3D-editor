// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { registerActions, runAction } from '@/core/actions/registry'
import { useViewportClips } from '@/features/animation/viewportClips'
import { addActors } from '@/model/edits'
import { createActor, emptyLevel } from '@/model/factory'
import { sequenceFromOtio } from '@/model/sequenceOtio'
import { writeMotion } from '@/runtime/animation/motionGlb'
import { libraryWalk } from '@/runtime/animation/motion-fixtures'
import { openLevel } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import type { FileSystem } from '@/vfs/types'
import { SEQUENCE_ACTIONS } from './actions'

/** The section as `levelSequence.get` answers it, in seconds. */
type SectionRead = {
  id: string
  clip: string
  start: number
  duration: number
  offset: number
  playRate: number
  loop: boolean
  fadeIn: number
  fadeOut: number
}
type BindingRead = {
  actorId: string
  animation: { trackId: string; lanes: { id: string; sections: SectionRead[] }[] } | null
}

let fs: FileSystem
let hero = ''

const ok = async (name: string, input: unknown) => {
  const result = await runAction(name, input)
  if (!result.ok) throw new Error(result.error)
  return result.data
}

async function track(path: string) {
  // `as`: the summary `levelSequence.get` answers, read for the one field these tests check.
  const read = (await ok('levelSequence.get', { path })) as { bindings: BindingRead[] }
  return read.bindings.find(binding => binding.actorId === hero)?.animation ?? null
}

beforeAll(() => registerActions(SEQUENCE_ACTIONS))

beforeEach(() => {
  fs = memoryFileSystem()
  useProjectStore.setState({ fs })
  const model = { ...createActor('model', { name: 'Hero' }), source: 'Models/Hero/manifest.json' }
  hero = model.id
  openLevel('Scenes/Main.scene.json', addActors(emptyLevel('Main'), [model]))
  useViewportClips.setState({ byActor: { [hero]: [{ name: 'Jump', duration: 1.5 }] } })
  const walk = writeMotion(libraryWalk())
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string | URL) =>
      String(url).endsWith('/files.json')
        ? new Response(JSON.stringify(['Walk']))
        : new Response(walk.slice().buffer),
    ),
  )
})

afterEach(() => vi.unstubAllGlobals())

async function sequence() {
  // `as`: `levelSequence.create` answers the path it wrote.
  const made = (await ok('levelSequence.create', { template: 'custom', open: false })) as {
    path: string
  }
  return made.path
}

describe("a model's Skeletal Animation track, by action", () => {
  it('lays a clip of its own for its length at its rate, binding the model — one undo step', async () => {
    const path = await sequence()
    await ok('levelSequence.addAnimation', {
      path,
      actorId: hero,
      clip: 'Jump',
      time: 1,
      playRate: 2,
    })
    const lanes = (await track(path))?.lanes
    expect(lanes?.[0]?.sections[0]).toMatchObject({ clip: 'Jump', start: 1, duration: 0.76 })
    await ok('levelSequence.undo', { path })
    expect(await track(path)).toBeNull()
  })

  it('copies a library clip into the project, its section as long as the file', async () => {
    const path = await sequence()
    await ok('levelSequence.addAnimation', { path, actorId: hero, clip: 'Walk', time: 0 })
    const section = (await track(path))?.lanes[0]?.sections[0]
    expect(section?.clip).toBe('Animations/Walk.glb')
    expect((await fs.stat('Animations/Walk.glb'))?.kind).toBe('file')
    expect(section?.duration).toBeGreaterThan(0)
  })

  it('edits, moves to a new lane and removes a section, each its own step', async () => {
    const path = await sequence()
    // `as`: the section id the action answers.
    const added = (await ok('levelSequence.addAnimation', {
      path,
      actorId: hero,
      clip: 'Jump',
      duration: 2,
    })) as { sectionId: string }
    await ok('levelSequence.editAnimation', {
      path,
      sectionId: added.sectionId,
      loop: false,
      fadeIn: 0.5,
      offset: 0.25,
    })
    const first = await track(path)
    expect(first?.lanes[0]?.sections[0]).toMatchObject({ loop: false, fadeIn: 0.5, offset: 0.25 })
    // `as`: the lane id the action answers.
    const lane = (await ok('levelSequence.addAnimationLane', {
      path,
      trackId: first?.trackId,
    })) as { laneId: string }
    await ok('levelSequence.editAnimation', {
      path,
      sectionId: added.sectionId,
      laneId: lane.laneId,
    })
    expect((await track(path))?.lanes.map(one => one.sections.length)).toEqual([0, 1])
    await ok('levelSequence.removeAnimation', { path, sectionIds: [added.sectionId] })
    expect((await track(path))?.lanes[1]?.sections).toEqual([])
  })

  it('saves the track into the .otio, read back the same', async () => {
    const path = await sequence()
    await ok('levelSequence.addAnimation', { path, actorId: hero, clip: 'Jump', fadeOut: 0.2 })
    await ok('levelSequence.save', { path })
    const written = sequenceFromOtio(JSON.parse(new TextDecoder().decode(await fs.read(path))))
    const section = written.bindings[0]?.animation?.lanes[0]?.sections[0]
    expect(section).toMatchObject({ clip: 'Jump', fadeOut: 200_000 })
  })

  it('refuses a track on an actor that is no model', async () => {
    const path = await sequence()
    const box = createActor('mesh', { name: 'Box' })
    openLevel('Scenes/Main.scene.json', addActors(emptyLevel('Main'), [box]))
    const result = await runAction('levelSequence.addTrack', {
      path,
      actorId: box.id,
      property: 'animation',
    })
    expect(result.ok).toBe(false)
  })
})
