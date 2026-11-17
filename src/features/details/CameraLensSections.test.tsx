// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { beforeAll, describe, expect, it } from 'vitest'
import { registerActions } from '@/core/actions/registry'
import { LEVEL_ACTIONS } from '@/features/level/actions'
import { createActor, emptyLevel } from '@/model/factory'
import type { ActorOf } from '@/model/level'
import { openLevel, useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { serveEngineSchema } from '@/testing/engineSchema-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { fireEvent, render, waitFor } from '@/testing/library-fixtures'
import { CameraLensSections } from './CameraLensSections'

beforeAll(async () => {
  // The lens's rows are the engine's film camera's, drawn from its schema.
  await serveEngineSchema()
  registerActions(LEVEL_ACTIONS)
})

/** A camera whose lens names `cine`, open in its scene. */
function cameraOf(cine: Record<string, string | number>): ActorOf<'camera'> {
  const camera = { ...createActor('camera'), id: 'cam', cine }
  if (camera.kind !== 'camera') throw new Error('no camera')
  // A project open: an edit is an action, which asks for one.
  useProjectStore.setState({ fs: memoryFileSystem() })
  openLevel('Scenes/Main.scene.json', { ...emptyLevel('Main'), actors: [camera] })
  return camera
}

const control = (scId: string) => document.querySelector(`[data-sc="field:${scId}"]`)
/** Whether the row takes a change: the editor greys a row by `aria-disabled`, on it or around it. */
const live = (scId: string) => !control(scId)?.closest('[aria-disabled="true"]')
const lensOf = () => {
  const actor = useLevelStore.getState().level?.actors.find(one => one.id === 'cam')
  return actor?.kind === 'camera' ? actor.cine : undefined
}

describe('a camera’s lens and focus in Details', () => {
  it('draws every field of the engine’s film camera, the focus’s waiting on its method', async () => {
    render(<CameraLensSections actor={cameraOf({})} />)
    await waitFor(() => expect(control('camera.lens.focalLength')).not.toBeNull())
    for (const field of ['minFocalLength', 'squeezeFactor', 'cropAspectRatio'])
      expect(control(`camera.lens.${field}`), field).not.toBeNull()
    expect(live('camera.lens.aperture'), 'aperture').toBe(false)
    expect(live('camera.focus.focusDistance'), 'focusDistance').toBe(false)
    expect(live('camera.focus.focusSmoothing'), 'focusSmoothing').toBe(false)
  })

  it('frees a manual focus’s rows, the tracked ones staying greyed', async () => {
    render(<CameraLensSections actor={cameraOf({ focusMethod: 'manual' })} />)
    await waitFor(() => expect(live('camera.focus.focusDistance')).toBe(true))
    expect(live('camera.lens.aperture')).toBe(true)
    expect(live('camera.focus.focusSmoothing')).toBe(false)
  })

  it('draws the plane in focus once the camera focuses, its colour once it is drawn', async () => {
    const { unmount } = render(<CameraLensSections actor={cameraOf({})} />)
    await waitFor(() => expect(control('camera.focus.focusPlane')).not.toBeNull())
    expect(live('camera.focus.focusPlane')).toBe(false)
    unmount()

    const focusing = render(<CameraLensSections actor={cameraOf({ focusMethod: 'manual' })} />)
    await waitFor(() => expect(live('camera.focus.focusPlane')).toBe(true))
    expect(live('camera.focus.focusPlaneColor')).toBe(false)
    const toggle = control('camera.focus.focusPlane')
    if (!toggle) throw new Error('no focus plane switch')
    fireEvent.click(toggle)
    const plane = () => useLevelStore.getState().level?.actors.find(one => one.id === 'cam')
    await waitFor(() => expect(plane()).toMatchObject({ focusPlane: true }))
    const drawn = plane()
    if (drawn?.kind !== 'camera') throw new Error('no camera')
    focusing.rerender(<CameraLensSections actor={drawn} />)
    expect(live('camera.focus.focusPlaneColor')).toBe(true)
  })

  it('writes a film preset as the two sizes of the camera’s lens', async () => {
    render(<CameraLensSections actor={cameraOf({ focalLength: 50 })} />)
    await waitFor(() => expect(control('camera.lens.sensorPreset')).not.toBeNull())
    const preset = control('camera.lens.sensorPreset')
    if (!(preset instanceof HTMLSelectElement)) throw new Error('no preset choice')

    fireEvent.change(preset, { target: { value: 'fullFrame' } })

    await waitFor(() =>
      expect(lensOf()).toEqual({ focalLength: 50, sensorWidth: 36, sensorHeight: 24 }),
    )
  })
})
