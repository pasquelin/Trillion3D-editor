// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { SECOND } from '@shared/domain/time'
import { registerAllActions } from '@/core/actions/catalog'
import { runAction } from '@/core/actions/registry'
import { sequenceRows } from '@/engines/timeline/sequenceBandRows'
import { sequenceDocuments } from '@/features/sequenceEditor/sequenceDocuments'
import { closePanel, documentId, setDocumentsApi, tabsHolding } from '@/features/shell/documents'
import { createActor, emptyLevel, meshActor } from '@/model/factory'
import type { Actor } from '@/model/level'
import { emptyChannels, emptySequence, type SequenceBinding } from '@/model/sequence'
import { setKeys } from '@/model/sequenceEdits'
import { openLevel, selectActors, useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { documentsCentre } from '@/testing/documentsCentre-fixtures'
import { droppedOnScene } from '@/testing/drop-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { parsedProject } from '@/testing/project-fixtures'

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
  useProjectStore.setState({
    project: parsedProject(modules),
    fs: memoryFileSystem({ [FIRE]: '{}' }),
  })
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
  /** What `level.addActor` answered the drop of the system's file. */
  const dropped = () => droppedOnScene({ id: FIRE, type: 'particleSystem', name: 'Fire' })

  it('places no effect, saying the module is off, and places one once it is back', async () => {
    const off = await dropped()
    expect(off.ok ? '' : off.error).toMatch(OFF)
    expect(useLevelStore.getState().level?.actors).toEqual([fire])

    project(undefined)
    expect((await dropped()).ok).toBe(true)
    expect(useLevelStore.getState().level?.actors).toHaveLength(2)
  })
})

describe('an effect’s Active track a sequence holds while the particles are off', () => {
  const FILM = 'Sequences/Film.seq.json'
  const lit: SequenceBinding = {
    id: 'b-fire',
    actorId: 'fire',
    name: 'Fire',
    tracks: [
      { property: 'active', id: 'active', channels: emptyChannels({ property: 'active' }) },
      { property: 'visible', id: 'shown', channels: emptyChannels({ property: 'visible' }) },
    ],
  }
  /** The effect's binding, its Active track keyed at 1 s, its Visibility at 2 s. */
  const film = setKeys(
    setKeys({ ...emptySequence('custom', null), bindings: [lit] }, 'active', SECOND, [1]),
    'shown',
    2 * SECOND,
    [1],
  )
  /** The lines of the band, the effect's binding unfolded, under the project's word `modules`. */
  const lines = (modules: Record<string, boolean> | undefined) =>
    sequenceRows(film, () => 'Fire', new Set(['b-fire']), modules).map(row => row.id)

  beforeEach(() => {
    sequenceDocuments.hold(FILM, film)
  })
  afterEach(() => sequenceDocuments.forget(FILM))

  // Its keys stay in the sequence: neither shown nor picked, so neither dragged, set nor deleted.
  it('is no line of the band, its Visibility one, both lines once the particles are on', () => {
    expect(lines({ particles: false })).not.toContain('active')
    expect(lines({ particles: false })).toContain('shown')
    expect(lines(undefined)).toContain('active')
  })

  it('has none of its keys moved, the Visibility’s moved as ever', async () => {
    const move = (trackId: string, time: number) =>
      said('levelSequence.moveKeys', { path: FILM, keys: [{ trackId, time }], by: 1 })

    expect(await move('active', 1)).toMatch(OFF)
    expect(sequenceDocuments.held(FILM).value).toBe(film)
    expect(await move('shown', 2)).toBe('')
    project(undefined)
    expect(await move('active', 1)).toBe('')
  })
})
