// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import { Project } from '@/model/project'
import { projectFs, useProjectStore } from '@/stores/project'
import { act, renderHook, waitFor } from '@/testing/library-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { decoder } from '@/vfs/types'
import {
  ownOptionsAfter,
  readModelSettings,
  updateModelSettings,
  useModelSettings,
} from './modelSettings'

const DEFAULTS = { scope: 'full', partitionGrid: { cellSize: 64 } }

describe("a model's settings file", () => {
  const MODEL = 'Models/Robot'

  beforeEach(() => useProjectStore.setState({ fs: memoryFileSystem(), project: null }))

  it('keeps both of two updates started together, the second starting from the first', async () => {
    await Promise.all([
      updateModelSettings(MODEL, settings => ({
        ...settings,
        options: { ...settings.options, triangleBudget: 1000 },
      })),
      updateModelSettings(MODEL, settings => ({ ...settings, source: 'Robot.fbx' })),
    ])

    expect(await readModelSettings(MODEL)).toEqual({
      source: 'Robot.fbx',
      options: { triangleBudget: 1000 },
    })
  })

  it('reads the marks an older file kept as rules, and writes them so', async () => {
    const fs = projectFs()
    await fs.write(
      `${MODEL}/.compile.json`,
      JSON.stringify({
        options: { objectSettings: { objects: [{ match: 'Wheel', farField: true }] } },
        marks: { Wheel: { hlodInclude: false }, Lamp: { hlodInstance: true } },
      }),
    )

    const read = await readModelSettings(MODEL)
    expect(read.options.objectSettings).toEqual({
      objects: [
        { match: { node: 'Lamp' }, hlodInstance: true },
        { match: 'Wheel', farField: true, hlodInclude: false },
      ],
    })
    await updateModelSettings(MODEL, settings => settings)
    const written: unknown = JSON.parse(decoder.decode(await fs.read(`${MODEL}/.compile.json`)))
    expect(written).toEqual({ options: read.options })
  })

  it('still reads an older file whose rules are of a form it does not read', async () => {
    const odd = { objectSettings: { objects: { Wheel: true } } }
    const marks = { Wheel: { hlodInclude: false } }
    await projectFs().write(`${MODEL}/.compile.json`, JSON.stringify({ options: odd, marks }))
    expect((await readModelSettings(MODEL)).options).toEqual(odd)

    // Nor when the project's own setting for every model is the one of that form.
    const project = Project.parse({
      format: 't3d-project',
      version: 1,
      id: 'p',
      name: 'Test',
      description: '',
      startLevel: 'Scenes/Main.scene.json',
      created: 0,
      template: 'blank',
      compiler: odd,
    })
    useProjectStore.setState({ project })
    await projectFs().write(`${MODEL}/.compile.json`, JSON.stringify({ options: {}, marks }))
    expect((await readModelSettings(MODEL)).options).toEqual({})
  })

  // The compiler takes its options under their names now: one saved under an earlier name would
  // reach it unread, and an edit would write it back beside its new one.
  it('reads an option saved under an earlier name under its new one, and writes it so', async () => {
    const fs = projectFs()
    const path = `${MODEL}/.compile.json`
    await fs.write(path, JSON.stringify({ options: { meshBuild: { allowAssemblies: true } } }))

    const now = { meshBuild: { allowMeshAssemblies: true } }
    expect((await readModelSettings(MODEL)).options).toEqual(now)
    await updateModelSettings(MODEL, settings => ({ ...settings, source: 'Robot.glb' }))
    const written: unknown = JSON.parse(decoder.decode(await fs.read(path)))
    expect(written).toEqual({ source: 'Robot.glb', options: now })
  })

  it('lets the next update through when the one before it fails', async () => {
    const failed = updateModelSettings(MODEL, () => {
      throw new Error('refused')
    })
    const next = updateModelSettings(MODEL, settings => ({ ...settings, source: 'Robot.glb' }))

    await expect(failed).rejects.toThrow('refused')
    expect(await next).toMatchObject({ source: 'Robot.glb' })
  })

  // Templates share their models' folders: the next project's `Models/Robot` is another model.
  it("shows the next project's settings of a model at the same path once it opens", async () => {
    const settingsOf = (source: string) => ({
      [`${MODEL}/.compile.json`]: JSON.stringify({ source, options: {} }),
    })
    useProjectStore.setState({ fs: memoryFileSystem(settingsOf('a.glb')) })
    const view = renderHook(() => useModelSettings(MODEL))
    await waitFor(() => expect(view.result.current?.settings.source).toBe('a.glb'))

    act(() => useProjectStore.setState({ fs: memoryFileSystem(settingsOf('b.glb')) }))

    await waitFor(() => expect(view.result.current?.settings.source).toBe('b.glb'))
    view.unmount()
  })
})

describe("a model's own options after an edit", () => {
  it('keep what the edit did not touch, even equal to the project', () => {
    const own = { scope: 'full', triangleBudget: 1000 }
    const before = { ...DEFAULTS, ...own }
    const after = { ...before, hlod: { levels: 2 } }
    expect(ownOptionsAfter(own, before, after, DEFAULTS)).toEqual({ ...own, hlod: { levels: 2 } })
  })

  it("give an option back to the project once the edit makes it the project's", () => {
    const own = { scope: 'slice' }
    const before = { ...DEFAULTS, ...own }
    expect(ownOptionsAfter(own, before, { ...before, scope: 'full' }, DEFAULTS)).toEqual({})
  })

  it('leave out for this model an option of the project the edit took away', () => {
    const before = { ...DEFAULTS }
    const { partitionGrid: _gone, ...after } = { ...before, partitionGrids: [{}] }
    expect(ownOptionsAfter({}, before, after, DEFAULTS)).toEqual({
      partitionGrid: null,
      partitionGrids: [{}],
    })
  })
})
