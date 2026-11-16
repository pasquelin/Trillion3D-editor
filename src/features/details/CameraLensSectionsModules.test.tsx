// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { createActor, emptyLevel } from '@/model/factory'
import { openLevel } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { serveEngineSchema } from '@/testing/engineSchema-fixtures'
import { act, render, waitFor } from '@/testing/library-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { parsedProject } from '@/testing/project-fixtures'
import { CameraLensSections } from './CameraLensSections'

/**
 * A camera's lens in Details while the project switches the effects off: its sections are split
 * once for the project's word on the modules, never again for a write of the project that leaves
 * that word as it was. The engine's `effects` module is named before the engine lists it.
 */

/** The fields each form of the sections was last drawn with, by its `scId`. */
const drawn = vi.hoisted(() => new Map<string, unknown>())
vi.mock('@/features/settings/SchemaForm', async importOriginal => ({
  ...(await importOriginal<typeof import('@/features/settings/SchemaForm')>()),
  SchemaForm: ({ scId, fields }: { scId: string; fields: unknown }) => {
    drawn.set(scId, fields)
    return null
  },
}))

/** A project open whose word on the modules is `modules`, parsed anew as each write parses it. */
const project = (modules: Record<string, boolean>): void =>
  useProjectStore.setState({ project: parsedProject(modules) })

beforeAll(async () => {
  // The lens's rows are the engine's cine camera's, drawn from its schema.
  await serveEngineSchema()
})

afterEach(() => {
  drawn.clear()
  useProjectStore.setState({ project: null, fs: null })
})

describe('a camera’s lens while the effects are switched off', () => {
  // Every write of the project — a rename, a setting — split the sections and drew the form again.
  it('is split once for a word on the modules, whatever object holds it', async () => {
    useProjectStore.setState({ fs: memoryFileSystem() })
    project({ effects: false })
    const camera = { ...createActor('camera'), id: 'cam' }
    if (camera.kind !== 'camera') throw new Error('no camera')
    openLevel('Scenes/Main.scene.json', { ...emptyLevel('Main'), actors: [camera] })
    const { rerender } = render(<CameraLensSections actor={camera} />)
    await waitFor(() => expect(drawn.get('camera.lens')).toBeDefined())
    const lens = drawn.get('camera.lens')

    act(() => project({ effects: false }))
    rerender(<CameraLensSections actor={camera} />)

    expect(drawn.get('camera.lens')).toBe(lens)
  })
})
