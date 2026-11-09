import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { aiRoleId } from '@shared/domain/aiRole'
import type { Job } from '@shared/domain/job'
import { registerActions, runAction } from '@/core/actions/registry'
import { allLayers, type Layer, type PixelLayer } from '@/engines/canvas/canvasState'
import { i18n } from '@/i18n/i18n'
import { canvasEntryOf, forgetCanvas, markCanvasReady } from '@/stores/canvases'
import { useCanvasViews } from '@/stores/canvasViews'
import { useLogStore } from '@/stores/editor'
import { useJobs } from '@/stores/jobs'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { IMAGE_ACTIONS } from './actions'
import { claimForPicture, connectPictureLanding } from './aiLanding'
import { fakeCanvasHost, picture } from './canvasHost-fixtures'
import { holdCanvasHost } from './canvasHosts'
import { ensurePicture } from './imageFiles'
import { setPictureOffer, type PictureOffer } from './pictureOffer'

const WALL = 'Textures/Wall.png'
const INPAINT = aiRoleId('image', 'inpaint')
const UPSCALE = aiRoleId('retouch', 'upscale')
const IMG2IMG = aiRoleId('image', 'img2img')

let release = (): void => undefined
let stop = (): void => undefined

const stack = () => {
  const state = canvasEntryOf(WALL)?.state
  if (!state) throw new Error('not held')
  return state
}

const layers = (): Layer[] => allLayers(stack().layers)
const steps = () => canvasEntryOf(WALL)?.history.past.length ?? 0

// `as`: landing reads the id, the status and the files alone.
const job = (status: Job['status'], assetIds: string[] = []) =>
  ({ id: 'job-1', status, assetIds }) as Job

/** The offer of the wall, as an edit or a plain source leaves it. */
function offered(edit: PictureOffer['edit']): PictureOffer {
  const generation = canvasEntryOf(WALL)?.generation
  if (generation === undefined) throw new Error('not held')
  const offer: PictureOffer = {
    generation,
    from: 'picture',
    edit,
    image: '.ai/Wall.png',
    mask: null,
  }
  setPictureOffer(offer)
  return offer
}

/** The job sent with `body`, running, then finished as `status` with `files`. */
function runs(body: Record<string, unknown>, role = INPAINT) {
  claimForPicture('job-1', body, role)
  useJobs.setState({ jobs: [job('running')] })
  return (status: Job['status'], files: string[] = []) =>
    useJobs.setState({ jobs: [job(status, files)] })
}

const SENT = { image: 'project:.ai/Wall.png' }

beforeAll(() => registerActions(IMAGE_ACTIONS))

beforeEach(async () => {
  useProjectStore.setState({
    fs: memoryFileSystem({
      [WALL]: picture(8, 4),
      'Images/out.png': picture(8, 4),
      'Images/out 2.png': picture(8, 4),
      'Images/big.png': picture(16, 8),
    }),
    roles: {},
  })
  useJobs.setState({ jobs: [] })
  await ensurePicture(WALL)
  const entry = canvasEntryOf(WALL)
  if (!entry) throw new Error('not held')
  release = holdCanvasHost(entry.generation, fakeCanvasHost())
  markCanvasReady(entry.generation)
  stop = connectPictureLanding()
})

afterEach(() => {
  stop()
  release()
  forgetCanvas(WALL)
  useCanvasViews.getState().forget(WALL)
  setPictureOffer(null)
})

describe('a result landing in the picture it was made from', () => {
  it('lands as a new layer above the active one, named after the edit, and one ⌘Z takes it off', async () => {
    offered('regenerate')
    const before = layers().map(layer => layer.id)
    runs(SENT)('succeeded', ['Images/out.png'])

    await vi.waitFor(() => expect(layers()).toHaveLength(before.length + 1))
    const landed = stack().layers.at(-1)
    expect(landed).toMatchObject({
      kind: 'pixel',
      source: 'Images/out.png',
      name: i18n.t('imageAi.layerRegenerate'),
    })
    expect(stack().activeLayerId).toBe(landed?.id)
    expect(steps()).toBe(1)

    const undone = await runAction('image.undo', { path: WALL }, 'mcp')
    expect(undone.ok).toBe(true)
    expect(layers().map(layer => layer.id)).toEqual(before)
  })

  it('lands each picture of the job as its own layer, numbered', async () => {
    offered(null)
    runs(SENT, IMG2IMG)('succeeded', ['Images/out.png', 'Images/out 2.png', 'Models/x.glb'])

    await vi.waitFor(() => expect(steps()).toBe(2))
    const name = i18n.t('capabilities.img2img')
    expect(
      stack()
        .layers.slice(-2)
        .map(layer => layer.name),
    ).toEqual([`${name} 1`, `${name} 2`])
  })

  it('grows the picture to an upscale’s size in the same step, undone together', async () => {
    offered('upscale')
    runs(SENT, UPSCALE)('succeeded', ['Images/big.png'])

    await vi.waitFor(() => expect(steps()).toBe(1))
    expect(stack()).toMatchObject({ width: 16, height: 8 })
    // `as`: the last layer is the one just placed, a pixel layer drawing the result.
    expect((stack().layers.at(-1) as PixelLayer).source).toBe('Images/big.png')

    await runAction('image.undo', { path: WALL }, 'mcp')
    expect(stack()).toMatchObject({ width: 8, height: 4 })
    expect(steps()).toBe(0)
  })

  it('lands nothing for a job sent without the picture, failed, or cancelled', async () => {
    offered('regenerate')
    runs({ image: 'project:Images/other.png' })('succeeded', ['Images/out.png'])
    runs(SENT)('failed', ['Images/out.png'])
    runs(SENT)('cancelled')
    // A claim goes with its finished job: succeeding later lands nothing either.
    useJobs.setState({ jobs: [job('succeeded', ['Images/out.png'])] })
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(steps()).toBe(0)
  })

  it('leaves the files in the project when the picture was closed, and says so', async () => {
    offered('cutout')
    const finish = runs(SENT)
    forgetCanvas(WALL)
    useLogStore.setState({ entries: [] })
    finish('succeeded', ['Images/out.png'])

    const said = i18n.t('imageAi.landedAside', {
      name: i18n.t('imageAi.layerCutout'),
      files: 'Images/out.png',
    })
    await vi.waitFor(() =>
      expect(useLogStore.getState().entries.map(entry => entry.text)).toContain(said),
    )
    expect(await useProjectStore.getState().fs?.stat('Images/out.png')).not.toBeNull()
  })
})
