// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { act, render } from '@/testing/library-fixtures'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { registerActions } from '@/core/actions/registry'
import { LEVEL_ACTIONS } from '@/features/level/actions'
import { createActor, emptyLevel, meshActor } from '@/model/factory'
import type { Actor } from '@/model/level'
import { openLevel, selectActors } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { serveEngineSchema } from '@/testing/engineSchema-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { parsedProject } from '@/testing/project-fixtures'
import { Details } from './Details'

/**
 * Details while the project switches the physics off: what acts in the simulation alone — a body,
 * a joint, a ragdoll, the scene's gravity — is not drawn; the actors stay, and the rest of theirs.
 */

const crate: Actor = { ...meshActor('box', 'Crate'), id: 'crate', physics: 'dynamic' }
const joint: Actor = { ...createActor('constraint'), id: 'joint' }
const model = createActor('model')
const hero: Actor = model.kind === 'model' ? { ...model, id: 'hero', ragdoll: {} } : model

const settle = () => act(() => new Promise(resolve => setTimeout(resolve, 0)))
const found = (handle: string) => document.querySelector(`[data-sc="field:${handle}"]`)

/** A project whose word on the modules is `modules`. */
function project(modules?: Record<string, boolean>): void {
  act(() => useProjectStore.setState({ project: parsedProject(modules), fs: memoryFileSystem() }))
}

beforeAll(async () => {
  registerActions(LEVEL_ACTIONS)
  await serveEngineSchema()
})

beforeEach(() => {
  openLevel('Scenes/Main.scene.json', { ...emptyLevel('Main'), actors: [crate, joint, hero] })
})

describe('Details of a module the project switched off', () => {
  it('draws no body of a mesh, which keeps its own rows', async () => {
    project({ physics: false })
    selectActors(['crate'])
    render(<Details />)
    await settle()

    expect(found('physics.physics')).toBeNull()
    expect(found('transform.position.x')).not.toBeNull()
  })

  it('draws a mesh’s body while the physics is on', async () => {
    project({ sky: false })
    selectActors(['crate'])
    render(<Details />)
    await settle()

    expect(found('physics.physics')).not.toBeNull()
  })

  it('draws none of a joint’s settings, the joint kept and placed', async () => {
    project({ physics: false })
    selectActors(['joint'])
    render(<Details />)
    await settle()

    expect(found('constraint.actorA')).toBeNull()
    expect(found('transform.position.x')).not.toBeNull()

    project(undefined)
    await settle()
    expect(found('constraint.actorA')).not.toBeNull()
  })

  it('draws no ragdoll of a model', async () => {
    project(undefined)
    selectActors(['hero'])
    render(<Details />)
    await settle()
    expect(found('ragdoll.on')).not.toBeNull()

    project({ physics: false })
    await settle()
    expect(found('ragdoll.on')).toBeNull()
  })

  it('draws no gravity in the scene’s World section, its other rows kept', async () => {
    project({ physics: false })
    render(<Details />)
    await settle()

    expect(found('world.gravity')).toBeNull()
    expect(found('world.killZ')).not.toBeNull()
  })
})

describe('Details of a scene whose project switched the sky off', () => {
  const section = (handle: string) => document.querySelector(`[data-sc="section:${handle}"]`)

  // The scene keeps its sky in its file; its colour behind is its own, drawn without the sky.
  it('draws the colour behind it, none of the sky’s parts nor what hangs, all back with the sky', async () => {
    project({ sky: false })
    render(<Details />)
    await settle()

    expect(found('world.background')).not.toBeNull()
    expect(found('world.backdropKind')).toBeNull()
    expect(found('world.skybox')).toBeNull()
    expect(section('world.sky.atmosphere')).toBeNull()

    project(undefined)
    await settle()
    expect(found('world.backdropKind')).not.toBeNull()
    expect(section('world.sky.atmosphere')).not.toBeNull()
  })
})

describe('Details of a particle effect whose project switched the particles off', () => {
  const effect: Actor = { ...createActor('particleEffect'), id: 'effect' }

  // Kept in the scene, it plays nothing: none of its settings is offered, its place is.
  it('draws none of its settings, the effect kept and placed, all back with them', async () => {
    openLevel('Scenes/Main.scene.json', { ...emptyLevel('Main'), actors: [effect] })
    project({ particles: false })
    selectActors(['effect'])
    render(<Details />)
    await settle()

    expect(found('particleEffect.autoActivate')).toBeNull()
    expect(found('transform.position.x')).not.toBeNull()

    project(undefined)
    await settle()
    expect(found('particleEffect.autoActivate')).not.toBeNull()
  })
})

describe('Details of a model and a camera whose project switched the animation off', () => {
  const section = (handle: string) => document.querySelector(`[data-sc="section:${handle}"]`)
  const shot: Actor = { ...createActor('camera'), id: 'shot' }

  // Kept in the scene, the model stands still: what it plays is not offered, its source is.
  it('draws nothing a model plays, all back with the animation', async () => {
    project({ animation: false })
    selectActors(['hero'])
    render(<Details />)
    await settle()

    expect(section('animation')).toBeNull()
    expect(found('model.source')).not.toBeNull()

    project(undefined)
    await settle()
    expect(section('animation')).not.toBeNull()
  })

  // The camera draws as a plain one: its field of view stays, its lens and its focus go.
  it('draws no lens nor focus of a camera, its own rows kept, back with the animation', async () => {
    openLevel('Scenes/Main.scene.json', { ...emptyLevel('Main'), actors: [shot] })
    project({ animation: false })
    selectActors(['shot'])
    render(<Details />)
    await settle()

    expect(section('camera.focus')).toBeNull()
    expect(found('camera.fov')).not.toBeNull()

    project(undefined)
    await settle()
    expect(section('camera.focus')).not.toBeNull()
  })
  // Its lens names its focal length, which rules its field while the animation is on; off, the
  // worlds draw it by its own field of view (`actorBuilt`), which its row then sets.
  it('lets its own field of view be set, no longer ruled by its lens', async () => {
    const made = createActor('camera')
    const lensed: Actor = made.kind === 'camera' ? { ...made, cine: { focalLength: 35 } } : made
    openLevel('Scenes/Main.scene.json', { ...emptyLevel('Main'), actors: [lensed] })
    project(undefined)
    selectActors([lensed.id])
    render(<Details />)
    await settle()
    const ruled = () => found('camera.fov')?.closest('[aria-disabled="true"]') ?? null
    expect(found('camera.fov')).not.toBeNull()
    expect(ruled()).not.toBeNull()

    project({ animation: false })
    await settle()
    expect(ruled()).toBeNull()
  })
})
