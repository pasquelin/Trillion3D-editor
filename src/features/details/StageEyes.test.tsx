// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { act, fireEvent, render, screen } from '@/testing/library-fixtures'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { registerActions } from '@/core/actions/registry'
import { LEVEL_ACTIONS } from '@/features/level/actions'
import { PARTITION_ACTIONS } from '@/features/level/partitionActions'
import { VIEW_ACTIONS } from '@/features/viewport/viewActions'
import { createActor, emptyLevel } from '@/model/factory'
import type { ActorOf } from '@/model/level'
import { useBuiltWorld } from '@/features/level/builtWorld'
import { NO_HLOD_VIEW, useEditorStore } from '@/stores/editor'
import { openLevel, selectActors } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { serveEngineSchema } from '@/testing/engineSchema-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { Details } from './Details'
import { builtLevels } from './useBuiltLevels'

/** A compiled model placed in the scene, its folder `Models/Tower`. */
function towerActor(): ActorOf<'model'> {
  const made = createActor('model', { name: 'Tower' })
  if (made.kind !== 'model') throw new Error('createActor made no model')
  return { ...made, id: 'tower', source: 'Models/Tower/native/full/manifest.json' }
}

const tower = towerActor()

const unfold = (title: string) => {
  const head = screen.getByRole('button', { name: new RegExp(`^${title}$`, 'i') })
  if (head.getAttribute('aria-expanded') === 'false') fireEvent.click(head)
}

/** The stage rows' eyes, the objects' first. */
const eyes = () => screen.getAllByRole('button', { name: 'Aperçu' })

/** Opens the scene with the tower, its model set to build `hlod`, and shows its HLOD section. */
async function draw(hlod: unknown) {
  useProjectStore.setState({
    fs: memoryFileSystem({ 'Models/Tower/.compile.json': JSON.stringify({ options: { hlod } }) }),
  })
  openLevel('Scenes/Main.scene.json', { ...emptyLevel('Main'), actors: [tower] })
  render(<Details />)
  unfold('HLOD')
  // The model's settings are read off the page's first draw.
  await act(() => new Promise(resolve => setTimeout(resolve, 0)))
}

beforeAll(async () => {
  registerActions([...LEVEL_ACTIONS, ...PARTITION_ACTIONS, ...VIEW_ACTIONS])
  await serveEngineSchema()
})

beforeEach(() => {
  useEditorStore.setState({ hlodView: NO_HLOD_VIEW })
  useBuiltWorld.setState({ built: null })
})

describe('the eye of a scene’s stage', () => {
  it('lights alone, though « Grouped » shows the objects too', async () => {
    await draw({ levels: 3 })
    const [objects, grouped] = eyes()
    if (!objects || !grouped) throw new Error('no eyes')

    fireEvent.click(grouped)
    await vi.waitFor(() =>
      expect(useEditorStore.getState().hlodView).toEqual({ level: 0, stage: 1, actor: null }),
    )
    expect(eyes().map(eye => eye.getAttribute('aria-pressed'))).toEqual([
      'false',
      'true',
      'false',
      'false',
      'false',
    ])

    fireEvent.click(eyes()[1] ?? grouped)
    await vi.waitFor(() => expect(useEditorStore.getState().hlodView).toEqual(NO_HLOD_VIEW))
  })

  it('is greyed past the levels the scene’s models build, saying why', async () => {
    await draw({ levels: 2 })
    // Objects, Grouped (level 0), near (level 1): built; medium and far: not.
    expect(eyes().map(eye => eye.getAttribute('aria-disabled'))).toEqual([
      null,
      null,
      null,
      'true',
      'true',
    ])
  })

  it('shows the objects alone for models compiled without HLOD', async () => {
    await draw(null)
    expect(eyes().filter(eye => eye.getAttribute('aria-disabled') === 'true')).toHaveLength(3)
  })

  it('shows every stage once the scene’s HLOD is built', async () => {
    useBuiltWorld.setState({ built: built([]) })
    await draw(null)
    expect(eyes().filter(eye => eye.getAttribute('aria-disabled') === 'true')).toHaveLength(0)
  })
})

/** The scene's build holding the tower, `stale` changed since. */
const built = (stale: string[]) => ({
  scene: 'Scenes/Main.scene.json',
  manifest: 'Scenes/Main_HLOD/native/full/manifest.json',
  revision: 1,
  actors: ['tower'],
  stale,
  settings: null,
})

/** The selected actor's stage eyes, and what each says. */
async function actorEyes() {
  act(() => selectActors(['tower']))
  unfold('HLOD')
  await act(() => new Promise(resolve => setTimeout(resolve, 0)))
  return eyes().map(eye => ({
    greyed: eye.getAttribute('aria-disabled') === 'true',
    says: eye.getAttribute('data-tooltip-content') ?? '',
  }))
}

describe('the eye of an actor’s stage', () => {
  it('waits for the scene’s HLOD to be built', async () => {
    await draw({ levels: 3 })
    const all = await actorEyes()
    expect(all.length).toBeGreaterThan(0)
    expect(all.every(eye => eye.greyed && /ne sont pas construits/.test(eye.says))).toBe(true)
  })

  it('waits for a build again once the actor changed', async () => {
    useBuiltWorld.setState({ built: built(['tower']) })
    await draw({ levels: 3 })
    expect((await actorEyes()).every(eye => /plus à jour/.test(eye.says))).toBe(true)
  })

  it('says an actor the build left out is not in it', async () => {
    useBuiltWorld.setState({ built: { ...built([]), actors: ['another'] } })
    await draw({ levels: 3 })
    expect((await actorEyes()).every(eye => /pas dans les HLOD/.test(eye.says))).toBe(true)
  })
})

describe('the levels a model builds', () => {
  it('are its chain’s, none without HLOD or streaming', () => {
    expect(builtLevels({})).toBe(0)
    expect(builtLevels({ hlod: {} })).toBe(4)
    expect(builtLevels({ hlod: { levels: 2 } })).toBe(2)
    expect(builtLevels({ hlod: {}, partitionGrid: false })).toBe(0)
  })
})
