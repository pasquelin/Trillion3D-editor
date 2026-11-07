import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { registerActions, runAction } from '@/core/actions/registry'
import { particleSystemOf, type ParticleSystem } from '@/model/particleSystem'
import { particleTemplate } from '@/model/particleTemplates'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { readJson, type FileSystem } from '@/vfs/types'
import { PARTICLE_ACTIONS } from './actions'
import { particleDocuments } from './particleDocuments'

const PATH = 'Effects/Fire.particles.json'
let fs: FileSystem

const ok = async (name: string, input: unknown) => {
  const result = await runAction(name, input)
  if (!result.ok) throw new Error(result.error)
  return result.data
}

const held = (): ParticleSystem => particleDocuments.held(PATH).value

beforeAll(() => registerActions(PARTICLE_ACTIONS))

beforeEach(async () => {
  fs = memoryFileSystem({ 'Scenes/Main.scene.json': '{}' })
  useProjectStore.setState({ fs })
  particleDocuments.forget(PATH)
  await ok('particleSystem.create', { template: 'fire', name: 'Fire', open: false })
})

describe('particle system actions', () => {
  it('writes a template into Effects', async () => {
    expect(particleSystemOf(await readJson(fs, PATH)).emitters.map(one => one.id)).toEqual([
      'flames',
      'embers',
    ])
  })

  it('adds a module with values, one undoable step', async () => {
    await ok('particleSystem.addModule', {
      path: PATH,
      emitter: 'embers',
      type: 'gravityForce',
      values: { gravity: [0, -2, 0] },
    })
    const embers = held().emitters[1]
    expect(embers?.modules.find(one => one.type === 'gravityForce')).toMatchObject({
      gravity: [0, -2, 0],
    })
    await ok('particleSystem.undo', { path: PATH })
    expect(held().emitters[1]?.modules.some(one => one.type === 'gravityForce')).toBe(false)
  })

  it('refuses an edit the format refuses, leaving the system as it was', async () => {
    const before = held()
    const result = await runAction('particleSystem.setModule', {
      path: PATH,
      emitter: 'flames',
      index: 0,
      patch: { loopDuration: -1 },
    })
    expect(result.ok).toBe(false)
    expect(held()).toBe(before)
  })

  it('links both ends of a range in one step', async () => {
    await ok('particleSystem.setParameter', {
      path: PATH,
      parameter: { name: 'Life', type: 'float', value: 3 },
    })
    const index = held().emitters[0]?.modules.findIndex(one => one.type === 'initializeParticle')
    await ok('particleSystem.linkInput', {
      path: PATH,
      emitter: 'flames',
      index,
      input: ['lifetimeMin', 'lifetimeMax'],
      parameter: 'Life',
    })
    expect(held().emitters[0]?.modules[index ?? -1]?.links).toEqual({
      lifetimeMin: 'Life',
      lifetimeMax: 'Life',
    })
  })

  it('duplicates and removes an emitter', async () => {
    const copied = await ok('particleSystem.addEmitter', { path: PATH, copyOf: 'flames' })
    expect(JSON.stringify(copied)).toContain('Flames 2')
    const copy = held().emitters[1]
    await ok('particleSystem.removeEmitter', { path: PATH, emitter: copy?.id })
    expect(held().emitters.map(one => one.id)).toEqual(['flames', 'embers'])
  })

  it('saves what it holds to the file', async () => {
    await ok('particleSystem.setEmitter', { path: PATH, emitter: 'embers', patch: { seed: 9 } })
    await ok('particleSystem.save', { path: PATH })
    expect(particleSystemOf(await readJson(fs, PATH)).emitters[1]?.seed).toBe(9)
  })

  describe('edited in Details with its JSON view open', () => {
    const typed = (change: (system: ParticleSystem) => void) => {
      const system = structuredClone(held())
      change(system)
      return JSON.stringify(system, null, 2)
    }

    it('keeps the text typed, and lands the edit over it', async () => {
      const text = typed(system => {
        const first = system.emitters[0]
        if (first) first.name = 'Typed'
      })
      particleDocuments.changeSource(PATH, text)
      await ok('particleSystem.setEmitter', { path: PATH, emitter: 'embers', patch: { seed: 9 } })
      expect(held().emitters[0]?.name).toBe('Typed')
      expect(held().emitters[1]?.seed).toBe(9)
      expect(particleDocuments.held(PATH).source).toContain('Typed')
      // The edit is its own step: undoing it gives the text back, not the file as it was.
      await ok('particleSystem.undo', { path: PATH })
      expect(held().emitters[0]?.name).toBe('Typed')
      expect(held().emitters[1]?.seed).not.toBe(9)
    })

    it('refuses the edit over a text that does not read, the text left as typed', async () => {
      const before = held()
      particleDocuments.changeSource(PATH, '{ "format": ')
      const result = await runAction('particleSystem.setEmitter', {
        path: PATH,
        emitter: 'embers',
        patch: { seed: 9 },
      })
      expect(result.ok).toBe(false)
      expect(particleDocuments.held(PATH).source).toBe('{ "format": ')
      expect(particleDocuments.held(PATH).ahead).toBe(true)
      expect(held()).toBe(before)
    })

    it('replaced whole by an agent, keeps the text typed one undo away', async () => {
      const text = typed(system => {
        const first = system.emitters[0]
        if (first) first.name = 'Typed'
      })
      particleDocuments.changeSource(PATH, text)
      await ok('particleSystem.set', { path: PATH, system: particleTemplate('smoke') })
      await ok('particleSystem.undo', { path: PATH })
      expect(held().emitters[0]?.name).toBe('Typed')
    })

    it('follows an edit in the text when nothing was typed', async () => {
      await ok('particleSystem.setEmitter', { path: PATH, emitter: 'embers', patch: { seed: 9 } })
      expect(particleDocuments.held(PATH).source).toContain('"seed": 9')
      expect(particleDocuments.held(PATH).ahead).toBe(false)
    })
  })

  it('says the preview is not shown when its tab is not open', async () => {
    const result = await runAction('particleSystem.preview', { path: PATH, command: 'restart' })
    expect(result.ok).toBe(false)
  })
})
