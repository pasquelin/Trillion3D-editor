// @vitest-environment jsdom
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { defineAction, registerActions, runAction } from '@/core/actions/registry'
import type { EngineModule, EngineSchema } from '@/engine/engineSchema'
import { openDocumentIds } from '@/features/shell/documents'
import type { Project } from '@/model/project'
import { useProjectStore } from '@/stores/project'
import { documentsCentre, MATERIAL } from '@/testing/documentsCentre-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { MODULE_ACTIONS } from './actions'
import { moduleTabs } from './moduleTabs'

const engineModule = (name: string): EngineModule => ({
  name,
  summary: `The ${name}.`,
  requires: [],
  parts: [],
  enabledByDefault: false,
})

vi.mock('@/engine/engineSchema', async importOriginal => ({
  ...(await importOriginal<typeof import('@/engine/engineSchema')>()),
  // `as`: the modules are all these actions read of the schema.
  loadEngineSchema: async () =>
    ({ modules: [engineModule('sky'), engineModule('physics')] }) as unknown as EngineSchema,
}))

/** The project as written: `updateProject` merges its modules as the real one does. */
vi.mock('@/project/projects', async () => {
  const { withModuleWords } = await import('@/engine/projectModules')
  const { useProjectStore: store } = await import('@/stores/project')
  return {
    updateProject: async ({ modules }: { modules: Record<string, boolean> }) => {
      const project = store.getState().project
      // `as`: the test's project carries only the modules these actions read and write.
      const next = { ...project, modules: withModuleWords(project?.modules, modules) } as Project
      store.setState({ project: next })
      return next
    },
  }
})

/** The ragdoll assets holding unsaved work, what their save writes, and whether it fails. */
const disk = vi.hoisted(() => ({ dirty: new Set<string>(), saved: [] as string[], fails: false }))

// A tab's unsaved work, as the documents' own rule reads it, is the ragdoll asset's held here.
vi.mock('@/features/document/documentKinds', async importOriginal => ({
  ...(await importOriginal<typeof import('@/features/document/documentKinds')>()),
  holdsUnsavedWork: ({ path }: { path: string }) => disk.dirty.has(path),
}))

/** A ragdoll asset's save, as ⌘S in its tab runs it: written, or refused by a read-only disk. */
const SAVE = defineAction({
  name: 'ragdollAsset.save',
  title: 'actions.level.save',
  description: 'Stands for the ragdoll asset’s save.',
  input: z.object({ path: z.string() }),
  risk: 'files',
  run: ({ path }) => {
    if (disk.fails) throw new Error('the disk is read-only')
    disk.dirty.delete(path)
    disk.saved.push(path)
    return { path }
  },
})

const HERO = 'Models/Hero.physics.json'

beforeAll(() => registerActions([...MODULE_ACTIONS, SAVE]))

beforeEach(() => {
  disk.dirty.clear()
  disk.saved = []
  disk.fails = false
  // `as`: the actions read the project's modules alone.
  useProjectStore.setState({ project: {} as Project, fs: memoryFileSystem({ [HERO]: '{}' }) })
  documentsCentre([
    ['material', MATERIAL],
    ['ragdollAsset', HERO],
  ])
})

describe('a module switched off while its documents are open', () => {
  it('closes their tabs, the others left open, and reopens none once back on', async () => {
    expect(moduleTabs(['physics'])).toEqual([`ragdollAsset:${HERO}`])

    const off = { name: 'physics', enabled: false, acknowledgeUse: true }
    expect((await runAction('modules.set', off, 'mcp')).ok).toBe(true)
    expect(openDocumentIds()).toEqual([`material:${MATERIAL}`])

    await runAction('modules.set', { name: 'physics', enabled: true }, 'mcp')
    expect(openDocumentIds()).toEqual([`material:${MATERIAL}`])
    expect(useProjectStore.getState().project?.modules).toBeUndefined()
  })

  it('closes nothing of a module that has no documents', async () => {
    await runAction('modules.set', { name: 'sky', enabled: false }, 'mcp')

    expect(openDocumentIds()).toEqual([`material:${MATERIAL}`, `ragdollAsset:${HERO}`])
  })
})

describe('a module switched off while a tab of its holds unsaved work', () => {
  const OFF = { name: 'physics', enabled: false, acknowledgeUse: true }

  it('refuses an agent that says nothing of it, closing nothing and switching nothing', async () => {
    disk.dirty.add(HERO)

    const result = await runAction('modules.set', OFF, 'mcp')

    expect(result.ok).toBe(false)
    expect(result.ok ? '' : result.error).toContain(HERO)
    expect(openDocumentIds()).toEqual([`material:${MATERIAL}`, `ragdollAsset:${HERO}`])
    expect(useProjectStore.getState().project?.modules).toBeUndefined()
  })

  it('saves it, then closes its tab, with saveFirst', async () => {
    disk.dirty.add(HERO)

    expect((await runAction('modules.set', { ...OFF, saveFirst: true }, 'mcp')).ok).toBe(true)

    expect(disk.saved).toEqual([HERO])
    expect(openDocumentIds()).toEqual([`material:${MATERIAL}`])
    expect(useProjectStore.getState().project?.modules).toEqual({ physics: false })
  })

  it('leaves the module on and the tab open when the save fails, saying why', async () => {
    disk.dirty.add(HERO)
    disk.fails = true

    const result = await runAction('modules.set', { ...OFF, saveFirst: true }, 'mcp')

    expect(result.ok ? '' : result.error).toContain('the disk is read-only')
    expect(openDocumentIds()).toContain(`ragdollAsset:${HERO}`)
    expect(useProjectStore.getState().project?.modules).toBeUndefined()
  })
})

describe('the particles switched off while a particle system is open', () => {
  // Its tab is the particles' (`DocumentKindSpec.module`): it closes with them, its file kept.
  it('names its tab among those that close, and no other', () => {
    const fire = 'Effects/Fire.particles.json'
    documentsCentre([
      ['material', MATERIAL],
      ['particleSystem', fire],
    ])

    expect(moduleTabs(['particles'])).toEqual([`particleSystem:${fire}`])
    expect(moduleTabs(['physics'])).toEqual([])
  })
})

describe('the animation switched off while a sequence and an animation graph are open', () => {
  // Both kinds are the animation's (`DocumentKindSpec.module`): they close with it, files kept.
  it('names their tabs among those that close, and no other', () => {
    const intro = 'Sequences/Intro.seq.json'
    const hero = 'Animations/Hero.anim.json'
    documentsCentre([
      ['material', MATERIAL],
      ['animationGraph', hero],
      ['levelSequence', intro],
    ])

    expect([...moduleTabs(['animation'])].sort()).toEqual([
      `animationGraph:${hero}`,
      `levelSequence:${intro}`,
    ])
    expect(moduleTabs(['particles'])).toEqual([])
  })
})
