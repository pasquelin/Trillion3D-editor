import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_ROLE_PATHS } from '@shared/domain/folderRole'
import { STUDIO_METADATA_KEY } from '@shared/domain/studioMetadata'
import type { Job } from '@shared/domain/job'
import { encodeRgbe } from '@shared/domain/rgbe'
import { isRecord } from '@shared/guards'
import { registerActions, runAction } from '@/core/actions/registry'
import { beginEditGesture, endEditGesture } from '@/core/gesture'
import { DOCUMENT_KIND_SPECS } from '@/features/document/documentKinds'
import { clearLog, useLogStore } from '@/stores/editor'
import { useJobs } from '@/stores/jobs'
import { useProjectStore } from '@/stores/project'
import { skyboxViewOf, useSkyboxViews } from '@/stores/skyboxViews'
import { useTasks } from '@/stores/tasks'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { openInStore } from '@/testing/project-fixtures'
import { readJson, walkEntries, type FileSystem } from '@/vfs/types'
import { TASK_ACTIONS } from '@/features/shell/taskActions'
import { SKYBOX_ACTIONS } from './actions'
import { skyboxDocuments } from './skyboxDocuments'

const PATH = 'Skyboxes/Dusk.gltf'
let fs: FileSystem

const ok = async (name: string, input: unknown) => {
  const result = await runAction(name, input)
  if (!result.ok) throw new Error(result.error)
  return result.data
}

const held = () => skyboxDocuments.held(PATH).value

beforeAll(() => registerActions([...SKYBOX_ACTIONS, ...TASK_ACTIONS]))

beforeEach(async () => {
  fs = memoryFileSystem({
    'Images/dusk.png': 'pixels',
    'Video/dusk.mp4': 'frames',
    'Audio/wind.wav': 'sound',
    'Models/Robot.gltf': '{}',
  })
  useProjectStore.setState({ fs, roles: { ...DEFAULT_ROLE_PATHS } })
  useJobs.setState({ jobs: [] })
  clearLog()
  skyboxDocuments.forget(PATH)
  await ok('skybox.create', { name: 'Dusk', open: false })
})

describe('sky actions', () => {
  it('writes an empty sky into Skyboxes, as a glTF that says it is one', async () => {
    const file = await readJson(fs, PATH)
    expect(file).toMatchObject({
      asset: { version: '2.0', extras: { [STUDIO_METADATA_KEY]: { documentKind: 'skybox' } } },
      scenes: [{ name: 'Dusk' }],
    })
  })

  it('refuses a sky outside the role’s folder, where it would read as a model', async () => {
    const result = await runAction('skybox.create', { name: 'Elsewhere', folder: 'Art' })
    expect(result.ok).toBe(false)
    expect(await fs.stat('Art/Elsewhere.gltf')).toBeNull()
  })

  it('lists the skies and leaves the models out', async () => {
    const listed = await ok('skybox.list', {})
    expect(listed).toEqual({ skies: [{ path: PATH, source: null, dirty: false }] })
  })

  it('refuses a model’s file', async () => {
    expect((await runAction('skybox.get', { path: 'Models/Robot.gltf' })).ok).toBe(false)
  })

  it('hangs a picture, one undoable step, and writes its link relative to the file', async () => {
    await ok('skybox.setSource', { path: PATH, source: 'Images/dusk.png' })
    expect(held().source).toEqual({ path: 'Images/dusk.png' })
    await ok('skybox.save', { path: PATH })
    expect(await readJson(fs, PATH)).toMatchObject({
      nodes: [{ extras: { [STUDIO_METADATA_KEY]: { source: '../Images/dusk.png' } } }, {}],
    })
    await ok('skybox.undo', { path: PATH })
    expect(held().source).toBeNull()
  })

  it('hangs a 360° video, and refuses what is neither a picture nor a video', async () => {
    await ok('skybox.setSource', { path: PATH, source: 'Video/dusk.mp4' })
    expect(held().source).toEqual({ path: 'Video/dusk.mp4' })
    expect((await runAction('skybox.setSource', { path: PATH, source: 'Audio/wind.wav' })).ok).toBe(
      false,
    )
    expect((await runAction('skybox.setSource', { path: PATH, source: 'Images/no.png' })).ok).toBe(
      false,
    )
  })

  it('records the model and the prompt a job of this project made the picture with', async () => {
    useProjectStore.setState({
      record: { id: 'here', name: 'Here', storage: 'opfs', created: 0, opened: 0 },
    })
    const job: Job = {
      id: 'job',
      targetId: 'model-a',
      label: 'Model A',
      prompt: 'a dusk over the sea',
      status: 'succeeded',
      progress: 1,
      createdAt: '',
      projectPath: 'here',
      assetIds: ['Images/dusk.png'],
    }
    useJobs.setState({ jobs: [job] })
    await ok('skybox.setSource', { path: PATH, source: 'Images/dusk.png' })
    expect(held().generation).toEqual({
      modelId: 'model-a',
      modelLabel: 'Model A',
      prompt: 'a dusk over the sea',
    })

    // A new source replaces the provenance: the old prompt would credit it with a picture it did
    // not make.
    await ok('skybox.setSource', { path: PATH, source: 'Video/dusk.mp4' })
    expect(held().generation).toBeUndefined()
    useProjectStore.setState({ record: null })
  })

  it('sets the sun and the environment, what is left out staying', async () => {
    await ok('skybox.setSun', { path: PATH, intensity: 2, color: '#ffcc66' })
    await ok('skybox.setEnvironment', { path: PATH, showBackground: false })
    expect(held().sun).toMatchObject({ intensity: 2, color: '#ffcc66', azimuth: 0 })
    expect(held().environment).toEqual({ intensity: 1, showBackground: false })
  })

  it('refuses a value past what the panel offers', async () => {
    expect((await runAction('skybox.setSun', { path: PATH, intensity: 11 })).ok).toBe(false)
    expect((await runAction('skybox.setEnvironment', { path: PATH, intensity: 5 })).ok).toBe(false)
    expect(
      (await runAction('skybox.setAdjustment', { path: PATH, key: 'exposure', value: 5 })).ok,
    ).toBe(false)
  })

  it('sets one dial, and brings them all back to neutral in one step', async () => {
    await ok('skybox.setAdjustment', { path: PATH, key: 'exposure', value: 1.5 })
    await ok('skybox.setAdjustment', { path: PATH, key: 'blur', value: 0.5 })
    await ok('skybox.resetAdjustments', { path: PATH })
    expect(held().adjustments).toMatchObject({ exposure: 0, blur: 0 })
    await ok('skybox.undo', { path: PATH })
    expect(held().adjustments).toMatchObject({ exposure: 1.5, blur: 0.5 })
  })

  it('makes one undo step of a drag, its gesture carried through', async () => {
    beginEditGesture()
    for (const exposure of [0.5, 1, 1.5]) {
      await runAction(
        'skybox.setAdjustment',
        { path: PATH, key: 'exposure', value: exposure },
        'ui',
      )
    }
    endEditGesture()
    expect(held().adjustments.exposure).toBe(1.5)
    await ok('skybox.undo', { path: PATH })
    expect(held().adjustments.exposure).toBe(0)
  })

  it('sets the view, in no file and no undo step', async () => {
    const before = await readJson(fs, PATH)
    await ok('skybox.setView', { path: PATH, view: 'cross', fieldOfView: 90, probes: false })
    expect(skyboxViewOf(useSkyboxViews.getState(), PATH)).toEqual({
      view: 'cross',
      fieldOfView: 90,
      probes: false,
    })
    expect(skyboxDocuments.isDirty(skyboxDocuments.held(PATH))).toBe(false)
    expect(await readJson(fs, PATH)).toEqual(before)
    expect((await runAction('skybox.setView', { path: PATH, fieldOfView: 200 })).ok).toBe(false)
  })

  it('refuses to export a sky with no source', async () => {
    // A project of its own, as an export aims at the one it was pressed in.
    openInStore(fs)
    const result = await runAction('skybox.export', {
      path: PATH,
      command: { kind: 'faces', size: 512 },
    })
    useProjectStore.setState({ record: null })
    expect(result).toMatchObject({ ok: false, error: expect.stringContaining('no source') })
  })

  describe('an export', () => {
    const radiance = () => {
      const pixels = new Float32Array(64 * 32 * 4).fill(1)
      return encodeRgbe(pixels, 64, 32)
    }
    const faces = { kind: 'faces', size: 512 }

    beforeEach(async () => {
      // A project of its own, as an export aims at the one it was pressed in.
      openInStore(fs)
      await fs.write('Images/dusk.hdr', radiance())
      await ok('skybox.setSource', { path: PATH, source: 'Images/dusk.hdr' })
    })
    afterEach(() => useProjectStore.setState({ record: null }))

    it('writes into a folder of the sky’s name, never over an earlier one', async () => {
      const first = await ok('skybox.export', { path: PATH, command: faces })
      expect(first).toMatchObject({ folder: 'Skyboxes/Dusk' })
      expect((await fs.stat('Skyboxes/Dusk/Dusk_Rt.png'))?.kind).toBe('file')

      const second = await ok('skybox.export', {
        path: PATH,
        command: { kind: 'panorama', target: 'sky.hdr' },
      })
      expect(second).toEqual({ folder: 'Skyboxes/Dusk 2', files: ['Skyboxes/Dusk 2/Dusk.hdr'] })
      expect((await fs.stat('Skyboxes/Dusk/Dusk_Rt.png'))?.kind).toBe('file')
    })

    it('runs under a row of the status line, gone once it ends', async () => {
      const labels: string[] = []
      const stop = useTasks.subscribe(({ running }) =>
        labels.push(...Object.values(running).map(row => row.label)),
      )
      await ok('skybox.export', { path: PATH, command: faces })
      stop()
      expect(new Set(labels)).toEqual(new Set(['Export du ciel Dusk']))
      expect(useTasks.getState().running).toEqual({})
    })

    it('writes nothing once stopped, and answers so', async () => {
      const asked = ok('skybox.export', { path: PATH, command: faces })
      await vi.waitFor(() => expect(Object.keys(useTasks.getState().running)).toHaveLength(1))
      const [row] = Object.values(useTasks.getState().running)
      useTasks.getState().cancelTask(row?.id ?? '')

      expect(await asked).toEqual({ cancelled: true })
      await new Promise(resolve => setTimeout(resolve, 50))
      expect(await fs.stat('Skyboxes/Dusk')).toBeNull()
    })

    // The bridge gives up on a call after 60 s: an export still running hands back its id first.
    it('answers its task’s id once it outlasts the wait, which task.wait follows', async () => {
      let release = (): void => {}
      const held = new Promise<void>(resolve => (release = resolve))
      const read = fs.read.bind(fs)
      vi.spyOn(fs, 'read').mockImplementation(async file => {
        if (file === 'Images/dusk.hdr') await held
        return read(file)
      })
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      try {
        const asked = ok('skybox.export', { path: PATH, command: faces })
        await vi.advanceTimersByTimeAsync(50_000)
        const answer = await asked
        expect(answer).toEqual({ taskId: expect.any(String) })
        const taskId = isRecord(answer) ? answer.taskId : null
        expect(useTasks.getState().running).toHaveProperty(String(taskId))
        vi.useRealTimers()

        release()
        expect(await ok('task.wait', { taskId, seconds: 50 })).toMatchObject({
          state: 'done',
          result: { folder: 'Skyboxes/Dusk' },
        })
      } finally {
        vi.useRealTimers()
      }
    })

    // A person pressed and is waiting: the end is said where they look, with the way to the files.
    it('tells a person where the files went, on a toast offering them', async () => {
      await runAction('skybox.export', { path: PATH, command: faces }, 'menu')
      const [line] = useLogStore.getState().unread
      expect(line).toMatchObject({
        text: 'Ciel exporté : 6 fichiers dans Skyboxes/Dusk',
        reveal: 'Skyboxes/Dusk/Dusk_Rt.png',
        announce: true,
      })
    })

    it('leaves an agent’s export to the journal: no toast for what no one pressed', async () => {
      await runAction('skybox.export', { path: PATH, command: faces }, 'mcp')
      expect(useLogStore.getState().unread).toEqual([])
      expect(useLogStore.getState().entries[0]?.reveal).toBe('Skyboxes/Dusk/Dusk_Rt.png')
    })

    it('says a failure out loud to a person, and hands it back to an agent', async () => {
      await fs.remove('Images/dusk.hdr')

      const byHand = await runAction('skybox.export', { path: PATH, command: faces }, 'menu')
      expect(byHand.ok).toBe(true)
      expect(useLogStore.getState().unread[0]).toMatchObject({
        level: 'error',
        text: 'L’export du ciel Dusk n’a pas abouti : son image n’a pas pu être lue.',
      })

      const byAgent = await runAction('skybox.export', { path: PATH, command: faces }, 'mcp')
      expect(byAgent.ok).toBe(false)
    })

    it('ends, writing nowhere, once another project opens during the render', async () => {
      const next = memoryFileSystem({})
      const read = fs.read.bind(fs)
      vi.spyOn(fs, 'read').mockImplementation(async file => {
        if (file === 'Images/dusk.hdr') openInStore(next, 'next')
        return read(file)
      })
      const before = (await walkEntries(fs, '')).map(entry => entry.path)

      const byAgent = await runAction('skybox.export', { path: PATH, command: faces }, 'mcp')

      expect(byAgent).toMatchObject({
        ok: false,
        error: expect.stringContaining('closed or changed'),
      })
      expect((await walkEntries(fs, '')).map(entry => entry.path)).toEqual(before)
      expect(await walkEntries(next, '')).toEqual([])
    })
  })

  describe('the sky of a picture', () => {
    const OTHER = 'Skyboxes/Gen.png'

    beforeEach(() => fs.write(OTHER, 'pixels'))
    afterEach(() => skyboxDocuments.forget('Skyboxes/Gen.gltf'))

    it('is made beside a picture of the skyboxes folder, written with it, nothing unsaved', async () => {
      const made = await ok('skybox.openPicture', { source: OTHER })
      expect(made).toEqual({ path: 'Skyboxes/Gen.gltf', made: true })

      const sky = skyboxDocuments.held('Skyboxes/Gen.gltf')
      expect(sky.value.source).toEqual({ path: OTHER })
      expect(skyboxDocuments.isDirty(sky)).toBe(false)
    })

    it('is the one that already hangs it, the second time: one file, one sky', async () => {
      await ok('skybox.openPicture', { source: OTHER })
      const again = await ok('skybox.openPicture', { source: OTHER })
      expect(again).toEqual({ path: 'Skyboxes/Gen.gltf', made: false })
    })

    it('goes in the skyboxes folder for a file filed anywhere else, which does not move', async () => {
      const made = await ok('skybox.openPicture', { source: 'Video/dusk.mp4' })
      expect(made).toEqual({ path: 'Skyboxes/dusk.gltf', made: true })
      expect((await fs.stat('Video/dusk.mp4'))?.kind).toBe('file')
      skyboxDocuments.forget('Skyboxes/dusk.gltf')
    })

    it('keeps the model that made it, when a generation of this project filed it', async () => {
      useJobs.setState({
        jobs: [
          {
            id: 'j',
            targetId: 'model',
            label: 'Model',
            status: 'succeeded',
            progress: 1,
            createdAt: '',
            assetIds: [OTHER],
          },
        ],
      })
      await ok('skybox.openPicture', { source: OTHER })
      expect(skyboxDocuments.held('Skyboxes/Gen.gltf').value.generation).toMatchObject({
        modelLabel: 'Model',
      })
    })

    it('refuses what no sky can hang', async () => {
      const result = await runAction('skybox.openPicture', { source: 'Audio/wind.wav' })
      expect(result).toMatchObject({ ok: false, error: expect.stringContaining('neither') })
    })
  })

  it('refuses an export size the menu does not offer', async () => {
    const result = await runAction('skybox.export', {
      path: PATH,
      command: { kind: 'faces', size: 100 },
    })
    expect(result.ok).toBe(false)
  })

  it('opens a file of ADS, its picture read from its link', async () => {
    const path = 'Skyboxes/Ads.gltf'
    await fs.write(
      path,
      JSON.stringify({
        asset: {
          version: '2.0',
          generator: 'AI Desktop Studio',
          extras: { [STUDIO_METADATA_KEY]: { documentId: 'ads-1', documentKind: 'skybox' } },
        },
        scene: 0,
        scenes: [
          {
            extras: { [STUDIO_METADATA_KEY]: { documentId: 'ads-1', documentKind: 'skybox' } },
            name: 'Ads',
            nodes: [0, 1],
          },
        ],
        nodes: [
          {
            name: 'Horizon',
            rotation: [0, 0, 0, 1],
            extras: { [STUDIO_METADATA_KEY]: { source: '../Images/dusk.png' } },
          },
          {
            name: 'Sun',
            rotation: [0, 0, 0, 1],
            extensions: { KHR_lights_punctual: { light: 0 } },
          },
        ],
        extensionsUsed: ['KHR_lights_punctual'],
        extensions: {
          KHR_lights_punctual: { lights: [{ type: 'directional', name: 'Sun', intensity: 3 }] },
        },
        extras: {
          [STUDIO_METADATA_KEY]: {
            source: { assetId: 'asset-dusk' },
            sun: { elevation: 0.5, azimuth: 1, intensity: 3, color: '#ffffff' },
          },
        },
      }),
    )
    const read = await ok('skybox.get', { path })
    expect(read).toMatchObject({
      content: { source: { path: 'Images/dusk.png' }, sun: { intensity: 3 } },
    })
    // Saved here, it is still the document it was to ADS.
    await ok('skybox.setSun', { path, intensity: 4 })
    await ok('skybox.save', { path })
    const written = await readJson(fs, path)
    expect(written).toMatchObject({
      asset: { extras: { [STUDIO_METADATA_KEY]: { documentId: 'ads-1' } } },
      extras: { [STUDIO_METADATA_KEY]: { sun: { intensity: 4 } } },
    })
    expect(JSON.stringify(written)).not.toContain('assetId')
    skyboxDocuments.forget(path)
  })

  it('opens a file holding more than a sky, and refuses to save over it', async () => {
    const path = 'Skyboxes/Mesh.gltf'
    const file = JSON.stringify({ asset: { version: '2.0' }, meshes: [{ primitives: [] }] })
    await fs.write(path, file)
    await ok('skybox.get', { path })
    const result = await runAction('skybox.save', { path })
    expect(result).toMatchObject({ ok: false, error: expect.stringContaining('meshes') })
    expect(await fs.read(path)).toEqual(new TextEncoder().encode(file))
    skyboxDocuments.forget(path)
  })

  it('refuses a file that is not glTF rather than opening it empty', async () => {
    const path = 'Skyboxes/Note.gltf'
    await fs.write(path, JSON.stringify({ note: 'not a sky' }))
    expect((await runAction('skybox.get', { path })).ok).toBe(false)
  })

  it('follows its file, what it holds beside it going along', async () => {
    await ok('skybox.setView', { path: PATH, view: 'faces' })
    const spec = DOCUMENT_KIND_SPECS.skybox
    spec.move?.(PATH, 'Skyboxes/Moved.gltf')
    expect(skyboxDocuments.entryOf('Skyboxes/Moved.gltf')).not.toBeNull()
    expect(skyboxViewOf(useSkyboxViews.getState(), 'Skyboxes/Moved.gltf').view).toBe('faces')
    spec.discard?.('Skyboxes/Moved.gltf')
    expect(useSkyboxViews.getState().views['Skyboxes/Moved.gltf']).toBeUndefined()
  })
})
