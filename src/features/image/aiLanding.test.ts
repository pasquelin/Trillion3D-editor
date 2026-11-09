import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { aiRoleId } from '@shared/domain/aiRole'
import { decodePng } from '@shared/domain/png'
import type { Job } from '@shared/domain/job'
import { registerActions, runAction } from '@/core/actions/registry'
import type { CanvasSelection } from '@/engines/canvas/canvasSelection'
import { allLayers, type Layer, type PixelLayer } from '@/engines/canvas/canvasState'
import { i18n } from '@/i18n/i18n'
import { canvasEntryOf, forgetCanvas, markCanvasReady } from '@/stores/canvases'
import { useCanvasViews } from '@/stores/canvasViews'
import { useLogStore } from '@/stores/editor'
import { useJobs } from '@/stores/jobs'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { stubOffscreenCanvas } from '@/testing/offscreenCanvas-fixtures'
import { IMAGE_ACTIONS } from './actions'
import { claimForPicture, connectPictureLanding, sweepAiFolder } from './aiLanding'
import { fakeCanvasHost, picture, pictureHeader, type HostCalls } from './canvasHost-fixtures'
import { holdCanvasHost } from './canvasHosts'
import { ensurePicture } from './imageFiles'
import { setPictureOffer, usePictureOffer, type PictureOffer } from './pictureOffer'

const WALL = 'Textures/Wall.png'
const INPAINT = aiRoleId('image', 'inpaint')
const UPSCALE = aiRoleId('retouch', 'upscale')
const IMG2IMG = aiRoleId('image', 'img2img')

let release = (): void => undefined
let stop = (): void => undefined
let calls: HostCalls = []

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

/** The wall's frame as an edit is prepared on it: the whole of its 8 × 4 pixels. */
const WHOLE = { frame: { x: 0, y: 0, width: 8, height: 4 }, before: { width: 8, height: 4 } }

/** The offer of the wall, as an edit or a plain source leaves it. */
function offered(edit: PictureOffer['edit'], more: Partial<PictureOffer> = {}): PictureOffer {
  const generation = canvasEntryOf(WALL)?.generation
  if (generation === undefined) throw new Error('not held')
  const offer: PictureOffer = {
    id: 'offer-1',
    generation,
    from: 'picture',
    edit,
    image: '.ai/Wall.png',
    mask: null,
    ...(edit === null ? {} : { prepared: WHOLE }),
    ...more,
  }
  setPictureOffer(offer)
  return offer
}

/** The project's files. */
const files = () => {
  const fs = useProjectStore.getState().fs
  if (!fs) throw new Error('no project')
  return fs
}

/** The job sent with `offer`, running, then finished as `status` with `files`. */
function runs(role = INPAINT, offer = usePictureOffer.getState().offer) {
  if (!offer) throw new Error('nothing offered')
  claimForPicture('job-1', offer, role)
  useJobs.setState({ jobs: [job('running')] })
  return (status: Job['status'], files: string[] = []) =>
    useJobs.setState({ jobs: [job(status, files)] })
}

/** What the Output Log holds, line by line. */
const logged = () => useLogStore.getState().entries.map(entry => entry.text)

beforeAll(() => registerActions(IMAGE_ACTIONS))

beforeEach(async () => {
  useProjectStore.setState({
    fs: memoryFileSystem({
      [WALL]: picture(8, 4),
      'Images/out.png': picture(8, 4),
      'Images/out 2.png': picture(8, 4),
      'Images/big.png': picture(16, 8),
      '.ai/Wall.png': picture(8, 4),
      '.ai/Wall mask.png': picture(8, 4),
    }),
    roles: {},
  })
  useJobs.setState({ jobs: [] })
  await ensurePicture(WALL)
  const entry = canvasEntryOf(WALL)
  if (!entry) throw new Error('not held')
  calls = []
  release = holdCanvasHost(entry.generation, fakeCanvasHost(calls))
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
    runs()('succeeded', ['Images/out.png'])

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
    runs(IMG2IMG)('succeeded', ['Images/out.png', 'Images/out 2.png', 'Models/x.glb'])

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
    runs(UPSCALE)('succeeded', ['Images/big.png'])

    await vi.waitFor(() => expect(steps()).toBe(1))
    expect(stack()).toMatchObject({ width: 16, height: 8 })
    // `as`: the last layer is the one just placed, a pixel layer drawing the result.
    expect((stack().layers.at(-1) as PixelLayer).source).toBe('Images/big.png')

    await runAction('image.undo', { path: WALL }, 'mcp')
    expect(stack()).toMatchObject({ width: 8, height: 4 })
    expect(steps()).toBe(0)
  })

  it('grows the picture no further than the largest side, the result reduced, and says so', async () => {
    await files().write('Images/huge.png', pictureHeader(4100, 2050))
    useLogStore.setState({ entries: [] })
    offered('upscale')
    runs(UPSCALE)('succeeded', ['Images/huge.png'])

    await vi.waitFor(() => expect(steps()).toBe(1))
    expect(stack()).toMatchObject({ width: 2048, height: 1024 })
    expect(logged()).toContain(
      i18n.t('imageAi.landedFitted', {
        name: i18n.t('imageAi.layerUpscale'),
        width: 4100,
        height: 2050,
        max: 2048,
        grownWidth: 2048,
        grownHeight: 1024,
      }),
    )
  })

  it('lands nothing for a job failed or cancelled', async () => {
    const offer = offered('regenerate')
    runs(INPAINT, offer)('failed', ['Images/out.png'])
    runs(INPAINT, offer)('cancelled')
    // A claim goes with its finished job: succeeding later lands nothing either.
    useJobs.setState({ jobs: [job('succeeded', ['Images/out.png'])] })
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(steps()).toBe(0)
  })

  it('leaves the files in the project when the picture was closed, and says so', async () => {
    offered('cutout')
    const finish = runs()
    forgetCanvas(WALL)
    useLogStore.setState({ entries: [] })
    finish('succeeded', ['Images/out.png'])

    const said = i18n.t('imageAi.landedAside', {
      name: i18n.t('imageAi.layerCutout'),
      files: 'Images/out.png',
    })
    await vi.waitFor(() => expect(logged()).toContain(said))
    expect(await useProjectStore.getState().fs?.stat('Images/out.png')).not.toBeNull()
  })
})

describe('an edit’s result landing', () => {
  // The model's answer, whatever its size, is the picture redrawn: it covers it exactly.
  it('covers the picture exactly, of another size than it', async () => {
    offered('cutout')
    runs()('succeeded', ['Images/big.png'])

    await vi.waitFor(() => expect(steps()).toBe(1))
    expect(stack()).toMatchObject({ width: 8, height: 4 })
    expect(stack().layers.at(-1)).toMatchObject({ source: 'Images/big.png', fit: 'fill' })
  })

  // Outside the selection the model drifts: the selection it was prepared with masks it.
  it('masks regenerate’s layer by the selection it was prepared with, in the same step', async () => {
    const kept: Exclude<CanvasSelection, null> = {
      kind: 'ellipse',
      rect: { x: 1, y: 1, width: 4, height: 2 },
    }
    offered('regenerate', { selection: kept })
    // Selected otherwise since: what was prepared is what lands.
    useCanvasViews.getState().setSelection(WALL, null)
    runs()('succeeded', ['Images/out.png'])

    await vi.waitFor(() => expect(steps()).toBe(1))
    const landed = stack().layers.at(-1)
    expect(landed?.mask).toMatchObject({ enabled: true })
    expect(calls.filter(call => call.name === 'fillMask').map(call => call.args)).toEqual([
      [landed?.id, kept],
    ])

    await runAction('image.undo', { path: WALL }, 'mcp')
    expect(steps()).toBe(0)
  })
})

describe('an edit’s result landing on a picture changed since it was prepared', () => {
  const said = () =>
    i18n.t('imageAi.landedMoved', { name: i18n.t('imageAi.layerExtend'), picture: WALL })

  // Extend undone: the result covers the grown frame, which stands round the picture again.
  it('lays it unstretched where the frame stood, said once for all its pictures', async () => {
    const frame = { x: -2, y: -1, width: 12, height: 6 }
    offered('extend', { prepared: { frame, before: { width: 8, height: 4 } } })
    useLogStore.setState({ entries: [] })
    runs()('succeeded', ['Images/out.png', 'Images/out 2.png'])

    await vi.waitFor(() => expect(steps()).toBe(2))
    expect(stack()).toMatchObject({ width: 8, height: 4 })
    expect(
      stack()
        .layers.slice(-2)
        .map(layer => 'fit' in layer && layer.fit),
    ).toEqual([frame, frame])
    expect(logged().filter(line => line === said())).toHaveLength(1)
  })

  it('lays it at the top-left corner at its prepared size once the picture took another size', async () => {
    offered('regenerate', {
      prepared: { frame: { x: 0, y: 0, width: 10, height: 5 }, before: { width: 10, height: 5 } },
    })
    runs()('succeeded', ['Images/out.png'])

    await vi.waitFor(() => expect(steps()).toBe(1))
    expect(stack().layers.at(-1)).toMatchObject({ fit: { x: 0, y: 0, width: 10, height: 5 } })
  })

  it('moves the kept selection’s mask with it', async () => {
    const kept: Exclude<CanvasSelection, null> = {
      kind: 'rect',
      rect: { x: 3, y: 2, width: 4, height: 2 },
    }
    offered('regenerate', {
      selection: kept,
      prepared: { frame: { x: -2, y: -1, width: 12, height: 6 }, before: { width: 8, height: 4 } },
    })
    runs()('succeeded', ['Images/out.png'])

    await vi.waitFor(() => expect(steps()).toBe(1))
    const landed = stack().layers.at(-1)
    expect(calls.filter(call => call.name === 'fillMask').map(call => call.args)).toEqual([
      [landed?.id, { kind: 'rect', rect: { x: 1, y: 1, width: 4, height: 2 } }],
    ])
  })

  // The picture is no longer the one the model saw: growing it to the answer would be a guess.
  it('leaves the picture’s size alone for an upscale', async () => {
    offered('upscale', {
      prepared: { frame: { x: 0, y: 0, width: 10, height: 5 }, before: { width: 10, height: 5 } },
    })
    runs(UPSCALE)('succeeded', ['Images/big.png'])

    await vi.waitFor(() => expect(steps()).toBe(1))
    expect(stack()).toMatchObject({ width: 8, height: 4 })
    expect(stack().layers.at(-1)).toMatchObject({ fit: { x: 0, y: 0, width: 10, height: 5 } })
  })
})

/** A drawing as the page decodes it, for the fake canvas to lay: 2 × 1 pixels, white. */
class FakeDrawing {
  src = ''
  readonly width = 2
  readonly height = 1
  readonly data = new Uint8ClampedArray(8).fill(255)
  async decode(): Promise<void> {}
}

describe('a vectorized result', () => {
  beforeEach(() => {
    stubOffscreenCanvas()
    vi.stubGlobal('Image', FakeDrawing)
  })
  afterEach(() => vi.unstubAllGlobals())

  // Drawn at the picture's size, then laid in the prepared frame, it was squashed and stretched.
  it('is drawn in pixels at the size it lands at, the prepared frame’s', async () => {
    await files().write('Images/Drawn.svg', new TextEncoder().encode('<svg/>'))
    offered('vectorize', {
      prepared: { frame: { x: 0, y: 0, width: 10, height: 5 }, before: { width: 10, height: 5 } },
    })
    runs()('succeeded', ['Images/Drawn.svg'])

    await vi.waitFor(() => expect(steps()).toBe(1))
    const drawn = decodePng(await files().read('Images/Drawn.png'))
    expect({ width: drawn.width, height: drawn.height }).toEqual({ width: 10, height: 5 })
    expect(stack().layers.at(-1)).toMatchObject({ source: 'Images/Drawn.png' })
  })
})

describe('a landing that fails past its pictures', () => {
  it('says so to the person, and lets the edit’s files go all the same', async () => {
    useLogStore.setState({ entries: [] })
    claimForPicture('job-1', offered('cutout'), INPAINT)
    // `as`: a job's files that cannot be read, which nothing of a picture's own landing catches.
    useJobs.setState({
      jobs: [{ id: 'job-1', status: 'succeeded', assetIds: null } as unknown as Job],
    })

    const said = i18n.t('imageAi.notLanded', { name: i18n.t('imageAi.layerCutout') })
    await vi.waitFor(() => expect(logged()).toContain(said))
    await vi.waitFor(async () => expect(await files().stat('.ai/Wall.png')).toBeNull())
  })
})

describe('the files an edit hands a model', () => {
  it('go once its job lands, fails or is cancelled, the edit’s offer with them', async () => {
    for (const status of ['succeeded', 'failed', 'cancelled'] satisfies Job['status'][]) {
      await files().write('.ai/Wall.png', picture(8, 4))
      await files().write('.ai/Wall mask.png', picture(8, 4))
      offered('regenerate', { mask: '.ai/Wall mask.png' })
      runs()(status, status === 'succeeded' ? ['Images/out.png'] : [])

      await vi.waitFor(async () => expect(await files().stat('.ai/Wall.png')).toBeNull())
      expect(await files().stat('.ai/Wall mask.png')).toBeNull()
      expect(usePictureOffer.getState().offer).toBeNull()
    }
  })

  it('stay while a newer offer names them, or for a plain source', async () => {
    offered('cutout')
    const finish = runs()
    // Prepared again meanwhile: the same file, now the newer offer's.
    const newer = offered('cutout')
    finish('failed')
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(await files().stat('.ai/Wall.png')).not.toBeNull()
    expect(usePictureOffer.getState().offer).toBe(newer)

    offered(null)
    runs(IMG2IMG)('succeeded', ['Images/out.png'])
    await vi.waitFor(() => expect(steps()).toBe(1))
    expect(await files().stat('.ai/Wall.png')).not.toBeNull()
  })

  // Replaced or taken back, an offer's files are of no use: a session of edits filled the folder.
  it('go as soon as their offer is replaced or taken back, no job out with them', async () => {
    await files().write('.ai/Wall first.png', picture(8, 4))
    await files().write('.ai/Wall second.png', picture(8, 4))
    offered('cutout', { image: '.ai/Wall first.png' })

    offered(null, { image: '.ai/Wall second.png' })
    await vi.waitFor(async () => expect(await files().stat('.ai/Wall first.png')).toBeNull())

    setPictureOffer(null)
    await vi.waitFor(async () => expect(await files().stat('.ai/Wall second.png')).toBeNull())
  })

  it('wait for a job sent with them, a plain source’s as an edit’s', async () => {
    await files().write('.ai/Wall first.png', picture(8, 4))
    offered(null, { image: '.ai/Wall first.png' })
    const finish = runs(IMG2IMG)
    offered(null, { image: '.ai/Wall second.png' })
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(await files().stat('.ai/Wall first.png')).not.toBeNull()

    finish('failed')
    await vi.waitFor(async () => expect(await files().stat('.ai/Wall first.png')).toBeNull())
  })

  // An edit prepared and never sent leaves them: an opening clears what a day has left.
  it('are swept as a project opens once a day old, and not before', async () => {
    expect(await sweepAiFolder(files())).toBe(0)
    expect(await files().stat('.ai/Wall.png')).not.toBeNull()

    const tomorrow = Date.now() + 25 * 60 * 60 * 1000
    expect(await sweepAiFolder(files(), tomorrow)).toBe(2)
    expect(await files().stat('.ai/Wall.png')).toBeNull()
    expect(await files().stat(WALL)).not.toBeNull()
  })
})
