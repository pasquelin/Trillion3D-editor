// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { registerAllActions } from '@/core/actions/catalog'
import { onAction, runAction, type ActionResult } from '@/core/actions/registry'
import type { Viewport } from '@/engine/viewport'
import { dropAsset } from '@/features/viewport/dropAsset'
import { closePanel, documentId, setDocumentsApi, tabsHolding } from '@/features/shell/documents'
import { createActor, emptyLevel, meshActor } from '@/model/factory'
import type { Actor } from '@/model/level'
import { Project } from '@/model/project'
import { openLevel, selectActors, useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { documentsCentre } from '@/testing/documentsCentre-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'

/**
 * The editor's actions as an agent finds them, against the whole catalog: every one that makes,
 * edits or plays a particle effect is refused while the project switches the particles off — by
 * its own tag, by the kind it places or edits, by the track it keys —, and none of the rest is.
 */

const FIRE = 'Effects/Fire.particles.json'
const INTRO = 'Sequences/Intro.seq.json'
const fire: Actor = { ...createActor('particleEffect'), id: 'fire' }

/** A project whose word on the modules is `modules`, a particle system on its disk. */
function project(modules?: Record<string, boolean>): void {
  const opened = Project.parse({
    format: 't3d-project',
    version: 1,
    id: 'modules',
    name: 'Modules',
    description: '',
    startLevel: 'Scenes/Main.scene.json',
    created: 1,
    template: 'blank',
    ...(modules && { modules }),
  })
  useProjectStore.setState({ project: opened, fs: memoryFileSystem({ [FIRE]: '{}' }) })
}

/** The refusal of an action of a module switched off (`moduleOffSaid`). */
const OFF = /The particles module is switched off/

/** What `name` answers an agent asking `input`: its refusal, or nothing when it ran. */
async function said(name: string, input: unknown): Promise<string> {
  const result = await runAction(name, input, 'mcp')
  return result.ok ? '' : result.error
}

beforeAll(() => registerAllActions())

beforeEach(() => {
  project({ particles: false })
  openLevel('Scenes/Main.scene.json', { ...emptyLevel('Main'), actors: [fire] })
})

afterEach(() => useProjectStore.setState({ project: null, fs: null }))

describe('an agent making or playing an effect while the particles are switched off', () => {
  it.each([
    ['level.addActor', { kind: 'particleEffect', patch: { system: FIRE } }],
    ['level.addActors', { actors: [{ kind: 'mesh', shape: 'box' }, { kind: 'particleEffect' }] }],
    ['level.updateActor', { id: 'fire', patch: { system: FIRE, autoActivate: false } }],
    ['levelSequence.spawn', { path: INTRO, kind: 'particleEffect' }],
    ['levelSequence.addTrack', { path: INTRO, actorId: 'fire', property: 'active' }],
    ['levelSequence.addKey', { path: INTRO, actorIds: ['fire'], properties: ['active'] }],
    ['particleSystem.list', {}],
    ['particleSystem.create', { template: 'fire' }],
    ['particleSystem.addEmitter', { path: FIRE }],
    ['particleSystem.preview', { path: FIRE, command: 'burst' }],
    ['particleSystem.undo', { path: FIRE }],
    ['library.list', { kind: 'particleSystem' }],
    ['files.open', { path: FIRE }],
  ])('is refused %s %j, told where it comes back', async (name, input) => {
    expect(await said(name, input)).toMatch(OFF)
  })

  // An effect stays in the scene: the Outliner renames it and hides it as any other actor.
  it.each([
    ['level.updateActor', { id: 'fire', patch: { name: 'Torch', visible: false } }],
    ['levelSequence.addTrack', { path: INTRO, actorId: 'fire', property: 'visible' }],
    ['levelSequence.addKey', { path: INTRO, actorIds: ['fire'], property: 'transform' }],
    ['library.list', {}],
  ])('is not refused %s %j, of no module', async (name, input) => {
    expect(await said(name, input)).not.toMatch(OFF)
  })

  it('finds no particle effect in the library, and every one once they are back on', async () => {
    const kinds = async () => {
      const result = await runAction('library.list', {}, 'mcp')
      // `as`: library.list answers one row per kind offered.
      return result.ok ? (result.data as { kind: string }[]).map(row => row.kind) : []
    }

    expect(await kinds()).not.toContain('particleSystem')
    project(undefined)
    expect(await kinds()).toContain('particleSystem')
  })

  it('is answered again once the particles are back on', async () => {
    project(undefined)

    expect(await said('level.addActor', { kind: 'particleEffect' })).toBe('')
    expect(await said('level.updateActor', { id: 'fire', patch: { autoActivate: false } })).toBe('')
  })

  // ⌘D, or ⌘C then ⌘V, made the effect `level.addActor` refuses.
  it('duplicates and pastes no effect, an actor of no module as ever', async () => {
    const crate: Actor = { ...meshActor('box', 'Crate'), id: 'crate' }
    openLevel('Scenes/Main.scene.json', { ...emptyLevel('Main'), actors: [fire, crate] })
    selectActors(['fire'])

    expect(await said('level.duplicate', {})).toMatch(OFF)
    expect(await said('level.copy', { ids: ['fire'] })).toBe('')
    expect(await said('level.paste', {})).toMatch(OFF)
    expect(useLevelStore.getState().level?.actors).toEqual([fire, crate])

    expect(await said('level.duplicate', { ids: ['crate'] })).toBe('')
    expect(await said('level.copy', { ids: ['crate'] })).toBe('')
    expect(await said('level.paste', {})).toBe('')
    expect(useLevelStore.getState().level?.actors).toHaveLength(4)
  })

  // An effect a sequence carries itself: its settings refused, its name as any actor's.
  it('edits none of the settings of an effect a sequence carries', async () => {
    project(undefined)
    const asked = { template: 'custom', open: false, scene: null }
    const made = await runAction('levelSequence.create', asked, 'mcp')
    // `as`: `levelSequence.create` answers the path it wrote.
    const { path } = (made.ok ? made.data : {}) as { path: string }
    const spawned = await runAction('levelSequence.spawn', { path, kind: 'particleEffect' }, 'mcp')
    // `as`: `levelSequence.spawn` answers the id of the actor it made.
    const { actorId } = (spawned.ok ? spawned.data : {}) as { actorId: string }
    // The word alone changes: the sequence stays held on the project's disk.
    useProjectStore.setState(({ project: held }) => ({
      project: held && { ...held, modules: { particles: false } },
    }))
    const update = (patch: Record<string, unknown>) =>
      said('levelSequence.updateSpawn', { path, actorId, patch })

    expect(await update({ system: FIRE })).toMatch(OFF)
    expect(await update({ name: 'Torch' })).toBe('')
  })

  // Refused before anything is shown: the sequence's tab, closed, stays closed.
  it('opens no tab of the sequence for an edit of its effect it refuses', async () => {
    project(undefined)
    documentsCentre()
    try {
      const asked = { template: 'custom', open: false, scene: null }
      const made = await runAction('levelSequence.create', asked, 'mcp')
      // `as`: `levelSequence.create` answers the path it wrote.
      const { path } = (made.ok ? made.data : {}) as { path: string }
      const spawn = { path, kind: 'particleEffect' }
      const spawned = await runAction('levelSequence.spawn', spawn, 'mcp')
      // `as`: `levelSequence.spawn` answers the id of the actor it made.
      const { actorId } = (spawned.ok ? spawned.data : {}) as { actorId: string }
      closePanel(documentId('levelSequence', path))
      useProjectStore.setState(({ project: held }) => ({
        project: held && { ...held, modules: { particles: false } },
      }))

      const patch = { system: FIRE }
      expect(await said('levelSequence.updateSpawn', { path, actorId, patch })).toMatch(OFF)
      expect(tabsHolding(path)).toEqual([])
      // Any other refusal the same: a parent the sequence does not carry.
      const under = { path, actorId, patch: { parentId: 'no such actor' } }
      expect(await said('levelSequence.updateSpawn', under)).not.toBe('')
      expect(tabsHolding(path)).toEqual([])
      // An edit it makes shows its tab, as before.
      const named = { path, actorId, patch: { name: 'Torch' } }
      expect(await said('levelSequence.updateSpawn', named)).toBe('')
      expect(tabsHolding(path)).not.toEqual([])
      closePanel(documentId('levelSequence', path))
    } finally {
      setDocumentsApi(null)
    }
  })
})

describe('a particle system file dropped on the scene while the particles are off', () => {
  // The view under the pointer: nothing hit, the grid where it fell.
  // `as`: a drop asks the view what lies under the pointer, and nothing else.
  const view = {
    sceneryAt: async () => null,
    groundAt: () => [0, 0, 0],
  } as unknown as Viewport

  /** What `level.addActor` answered the drop of the system's file. */
  async function dropped(): Promise<ActionResult> {
    const answered = new Promise<ActionResult>(resolve => {
      const off = onAction(({ name, result }) => {
        if (name !== 'level.addActor') return
        off()
        resolve(result)
      })
    })
    await dropAsset(view, Promise.resolve({ id: FIRE, type: 'particleSystem', name: 'Fire' }), 0, 0)
    return answered
  }

  it('places no effect, saying the module is off, and places one once it is back', async () => {
    const off = await dropped()
    expect(off.ok ? '' : off.error).toMatch(OFF)
    expect(useLevelStore.getState().level?.actors).toEqual([fire])

    project(undefined)
    expect((await dropped()).ok).toBe(true)
    expect(useLevelStore.getState().level?.actors).toHaveLength(2)
  })
})
