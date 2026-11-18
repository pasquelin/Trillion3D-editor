import '@/testing/engine-fixtures'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { registerActions, runAction } from '@/core/actions/registry'
import { ENGINE_ACTIONS } from '@/features/engine/actions'
import { emptyLevel, meshActor } from '@/model/factory'
import type { Actor } from '@/model/level'
import { openLevel, undoLevel, useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import schema from '../../../public/engine/schema.json'
import { LEVEL_ACTIONS } from './actions'

const crate: Actor = { ...meshActor('box', 'Crate'), id: 'crate', physics: 'dynamic' }

beforeAll(() => {
  registerActions([...LEVEL_ACTIONS, ...ENGINE_ACTIONS])
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify(schema)))
})

beforeEach(() => {
  useProjectStore.setState({ fs: memoryFileSystem() })
  openLevel('Scenes/Main.scene.json', { ...emptyLevel('Main'), actors: [crate] })
})

const actor = () => useLevelStore.getState().level?.actors.find(one => one.id === 'crate')

describe('the options an agent sets on an actor', () => {
  it('are listed with their meaning by level.actorSchema', async () => {
    const mesh = JSON.stringify(await runAction('level.actorSchema', { kind: 'mesh' }))

    expect(mesh).toContain('tilesPerMetre')
    expect(mesh).toContain('normalMap')
    expect(mesh).toContain('glass')
  })

  it('list where a texture goes, with what each field does', async () => {
    const mesh = JSON.stringify(await runAction('level.actorSchema', { kind: 'mesh' }))

    for (const field of ['uvMode', 'uvOffsetU', 'uvOffsetV', 'uvRotation'])
      expect(mesh).toContain(field)
    expect(mesh).toContain('stretch')
    expect(mesh).toContain('world')
  })

  it('place a texture in one undo step', async () => {
    await runAction('level.updateActor', {
      id: 'crate',
      patch: {
        material: {
          uvMode: 'world',
          tilesPerMetre: 2,
          uvOffsetU: 0.5,
          uvOffsetV: -0.25,
          uvRotation: 45,
        },
      },
    })
    const placed = actor()
    expect(placed?.kind === 'mesh' && placed.material).toMatchObject({
      uvMode: 'world',
      tilesPerMetre: 2,
      uvOffsetU: 0.5,
      uvOffsetV: -0.25,
      uvRotation: 45,
    })

    undoLevel()
    const back = actor()
    expect(back?.kind === 'mesh' && 'uvMode' in back.material).toBe(false)
    expect(back?.kind === 'mesh' && 'uvRotation' in back.material).toBe(false)
  })

  it('refuse a mode that does not exist, and a turn past a full one', async () => {
    const refused = async (material: Record<string, unknown>) =>
      (await runAction('level.updateActor', { id: 'crate', patch: { material } })).ok

    expect(await refused({ uvMode: 'tiled' })).toBe(false)
    expect(await refused({ uvRotation: 720 })).toBe(false)
  })

  it('dress a material in one undo step', async () => {
    await runAction('level.updateActor', {
      id: 'crate',
      patch: { material: { kind: 'physical', transmission: 1, normalMap: 'Images/N.png' } },
    })
    const dressed = actor()
    expect(dressed?.kind === 'mesh' && dressed.material).toMatchObject({
      kind: 'physical',
      transmission: 1,
      normalMap: 'Images/N.png',
    })

    undoLevel()
    const back = actor()
    expect(back?.kind === 'mesh' && back.material.kind).toBeUndefined()
  })

  it('put a mesh in the light groups, three flags or nothing', async () => {
    const channels = { channel0: false, channel1: true, channel2: false }
    await runAction('engine.setActorFields', {
      id: 'crate',
      target: 'object',
      values: { lightGroups: channels },
    })
    expect(actor()?.engine?.object?.lightGroups).toEqual(channels)

    const refused = await runAction('engine.setActorFields', {
      id: 'crate',
      target: 'object',
      values: { lightGroups: { channel0: 'yes' } },
    })
    expect(refused).toMatchObject({ ok: false, error: expect.stringMatching(/lightGroups/) })
  })

  // A patch reads as the scene's file does: the engine's fields under their names now, what the
  // user named as given.
  it('take an engine field under the name it had, the actor’s own words as given', async () => {
    const result = await runAction('level.updateActor', {
      id: 'crate',
      patch: { name: 'renderCustomDepth', engine: { object: { renderCustomDepth: true } } },
    })
    expect(result.ok ? '' : result.error).toBe('')
    expect(actor()?.name).toBe('renderCustomDepth')
    expect(actor()?.engine?.object).toEqual({ renderMarkedDepth: true })
  })

  it('give a body its damping, and refuse one that is not a pair of rates', async () => {
    await runAction('engine.setActorFields', {
      id: 'crate',
      target: 'physics',
      values: { damping: { linear: 0.2, angular: 0.4 } },
    })
    expect(actor()?.engine?.physics?.damping).toEqual({ linear: 0.2, angular: 0.4 })

    const refused = await runAction('engine.setActorFields', {
      id: 'crate',
      target: 'physics',
      values: { damping: { linear: -1 } },
    })
    expect(refused).toMatchObject({ ok: false, error: expect.stringMatching(/damping/) })
  })

  // An agent's other route to a body: what engine.setActorFields refuses, this one does too.
  it.each([
    [{ type: 'sphere', radius: -1 }, /positive radius/],
    [{ type: 'cone' }, /must be one of/],
    [{ radius: 2 }, /must be one of/],
    ['box', /shape is an object/],
  ])('refuse a body a shape the engine could not make, and store nothing', async (shape, why) => {
    const refused = await runAction('level.updateActor', {
      id: 'crate',
      patch: { engine: { physics: { shape } } },
    })

    expect(refused).toMatchObject({ ok: false, error: expect.stringMatching(why) })
    expect(actor()?.engine?.physics?.shape).toBeUndefined()
  })
})
