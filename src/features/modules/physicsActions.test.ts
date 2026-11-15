// @vitest-environment jsdom
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { registerAllActions } from '@/core/actions/catalog'
import { runAction } from '@/core/actions/registry'
import { createActor, emptyLevel, meshActor } from '@/model/factory'
import type { Actor } from '@/model/level'
import { Project } from '@/model/project'
import { openLevel, useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'

/**
 * The editor's actions as an agent finds them, against the whole catalog: every one that sets
 * something of the physics up is refused while the project switches it off — by its own tag, by
 * the kind it places or edits, or by the field it writes —, and none of the rest is.
 */

const HERO = 'Models/Hero.physics.json'
const crate: Actor = { ...meshActor('box', 'Crate'), id: 'crate', physics: 'dynamic' }
const joint: Actor = { ...createActor('constraint'), id: 'joint' }
const hero: Actor = { ...createActor('model'), id: 'hero' }

/** A project whose word on the modules is `modules`, its physics asset on its disk. */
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
  useProjectStore.setState({ project: opened, fs: memoryFileSystem({ [HERO]: '{}' }) })
}

/** The refusal of an action of a module switched off (`moduleOffSaid`). */
const OFF = /The physics module is switched off/

/** What `name` answers an agent asking `input`: its refusal, or nothing when it ran. */
async function said(name: string, input: unknown): Promise<string> {
  const result = await runAction(name, input, 'mcp')
  return result.ok ? '' : result.error
}

beforeAll(() => registerAllActions())

beforeEach(() => {
  project({ physics: false })
  openLevel('Scenes/Main.scene.json', { ...emptyLevel('Main'), actors: [crate, joint, hero] })
})

describe('an agent setting the physics up while the project switches it off', () => {
  it.each([
    ['level.addActor', { kind: 'constraint' }],
    ['level.addActor', { kind: 'mesh', shape: 'box', patch: { physics: 'dynamic' } }],
    ['level.addActors', { actors: [{ kind: 'mesh', shape: 'box' }, { kind: 'bodyCapsule' }] }],
    ['level.updateActor', { id: 'crate', patch: { mass: 3 } }],
    ['level.updateActor', { ids: ['crate', 'joint'], patch: { actorA: 'crate' } }],
    ['level.updateSettings', { gravity: 3 }],
    ['level.updateSettings', { player: { mode: 'aircraft' } }],
    ['level.setMachine', { id: 'crate', machine: 'car' }],
    ['model.setRagdoll', { id: 'hero', on: true }],
    ['engine.setActorFields', { id: 'crate', target: 'physics', values: { friction: 1 } }],
    ['engine.setActorFields', { id: 'crate', target: 'vehicle', values: { maxRPM: 5000 } }],
    ['engine.setPhysicsWorld', { values: { step: 0.01 } }],
    ['physicsAsset.list', {}],
    ['terrain.setLayerInfo', { id: 'ground', channel: 'r', friction: 0.5 }],
    ['levelSequence.spawn', { path: 'Sequences/Intro.seq.json', kind: 'constraint' }],
    ['files.open', { path: HERO }],
  ])('is refused %s %j, told where it comes back', async (name, input) => {
    expect(await said(name, input)).toMatch(OFF)
  })

  // An actor of the physics stays in the scene: the Outliner renames it and hides it as any other.
  it.each([
    ['level.addActor', { kind: 'mesh', shape: 'box', name: 'Prop' }],
    ['level.updateActor', { id: 'joint', patch: { name: 'Hinge', visible: false } }],
    ['level.updateSettings', { killZ: -50 }],
    ['terrain.setLayerInfo', { id: 'ground', channel: 'r', hardness: 0.5 }],
  ])('is not refused %s %j, of no module', async (name, input) => {
    expect(await said(name, input)).not.toMatch(OFF)
  })

  it('is answered again once the physics is back on', async () => {
    project(undefined)

    expect(await said('level.updateActor', { id: 'crate', patch: { mass: 3 } })).toBe('')
    expect(await said('level.addActor', { kind: 'constraint' })).toBe('')
  })

  // ⌘D, or ⌘C then ⌘V, made the joint `level.addActor` refuses.
  it('duplicates and pastes no joint', async () => {
    expect(await said('level.duplicate', { ids: ['joint'] })).toMatch(OFF)
    expect(await said('level.copy', { ids: ['joint'] })).toBe('')
    expect(await said('level.paste', {})).toMatch(OFF)
    expect(useLevelStore.getState().level?.actors).toEqual([crate, joint, hero])
  })
})
