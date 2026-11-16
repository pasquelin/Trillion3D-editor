// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { act, render, shown, waitFor } from '@/testing/library-fixtures'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { registerActions } from '@/core/actions/registry'
import { LEVEL_ACTIONS } from '@/features/level/actions'
import { createActor, emptyLevel } from '@/model/factory'
import type { ActorOf } from '@/model/level'
import { openLevel } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { serveEngineSchema } from '@/testing/engineSchema-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { parsedProject } from '@/testing/project-fixtures'
import { CameraLensSections } from './CameraLensSections'
import { PostSettingsSection } from './PostSettingsSection'

/**
 * What sets a post effect up in Details while the project switches the effects off: a scene's
 * bloom and depth of field, a camera's focus and aperture — not shown, what is saved kept; the
 * picture's exposure and a lens' framing stay. The engine's `effects` module is named before the
 * engine lists it.
 */

/** A project open whose word on the modules is `modules` (none: every module on). */
function project(modules?: Record<string, boolean>): void {
  useProjectStore.setState({ project: parsedProject(modules), fs: memoryFileSystem() })
}

/** A camera focusing by hand, its aperture and blades set, open in its scene. */
function lens(): ActorOf<'camera'> {
  const camera = { ...createActor('camera'), id: 'cam' }
  if (camera.kind !== 'camera') throw new Error('no camera')
  const focusing = { ...camera, cine: { focusMethod: 'manual', aperture: 2.8, bladeCount: 7 } }
  openLevel('Scenes/Main.scene.json', { ...emptyLevel('Main'), actors: [focusing] })
  return focusing
}

beforeAll(async () => {
  // The lens's rows are the engine's cine camera's, drawn from its schema.
  await serveEngineSchema()
  registerActions(LEVEL_ACTIONS)
})

afterEach(() => useProjectStore.setState({ project: null, fs: null }))

describe('a scene’s picture while the effects are switched off', () => {
  it('shows its exposure, not its bloom nor its depth of field, both back once on', async () => {
    project({ effects: false })
    const level = emptyLevel('Main')
    const post = { bloom: { intensity: 2 }, depthOfField: { focusDistance: 4, aperture: 2 } }
    openLevel('Scenes/Main.scene.json', { ...level, settings: { ...level.settings, post } })
    render(<PostSettingsSection />)

    await waitFor(() => expect(shown('world.post.exposureAuto')).toBe(true))
    expect(shown('world.post.bloomIntensity')).toBe(false)
    expect(shown('world.post.depthOfField')).toBe(false)

    act(() => project(undefined))
    await waitFor(() => expect(shown('world.post.bloomIntensity')).toBe(true))
    expect(shown('world.post.dofAperture')).toBe(true)
  })
})

describe('a camera’s lens while the effects are switched off', () => {
  it('keeps its framing, its focus and aperture gone, back once on', async () => {
    project({ effects: false })
    render(<CameraLensSections actor={lens()} />)

    await waitFor(() => expect(shown('camera.lens.focalLength')).toBe(true))
    for (const field of ['aperture', 'bladeCount', 'minFStop', 'minimumFocusDistance'])
      expect(shown(`camera.lens.${field}`), field).toBe(false)
    expect(shown('camera.focus.focusDistance')).toBe(false)
    expect(shown('camera.focus.focusPlane')).toBe(false)

    act(() => project(undefined))
    await waitFor(() => expect(shown('camera.lens.aperture')).toBe(true))
    expect(shown('camera.focus.focusPlane')).toBe(true)
  })
})
