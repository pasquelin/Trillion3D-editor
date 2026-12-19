import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { aiRoleId } from '@shared/domain/aiRole'
import { decodePng, encodePng, type RgbaImage } from '@shared/domain/png'
import { defineAction, RefusalForPerson, registerActions, runAction } from '@/core/actions/registry'
import { groupLayer } from '@/engines/canvas/canvasState'
import { addLayer } from '@/engines/canvas/commands'
import { i18n } from '@/i18n/i18n'
import { useAccounts } from '@/stores/accounts'
import {
  canvasEntryOf,
  forgetCanvas,
  markCanvasReady,
  runCanvasCommand,
  useCanvases,
} from '@/stores/canvases'
import { useCanvasViews } from '@/stores/canvasViews'
import { useModels } from '@/stores/models'
import { projectFs, useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { stubOffscreenCanvas } from '@/testing/offscreenCanvas-fixtures'
import { walkFiles, type FileSystem } from '@/vfs/types'
import { useFrontDocument } from '@/features/shell/documents'
import { sourcesFor } from '@/generation/generationInputs'
import { field } from '@/helpers/dynamicForm-fixtures'
import { IMAGE_ACTIONS } from './actions'
import { fakeCanvasHost, picture, type HostCalls } from './canvasHost-fixtures'
import { holdCanvasHost, type CanvasHost } from './canvasHosts'
import { IMAGE_MENU, refusalAt } from './imageMenus'
import { ensurePicture } from './imageFiles'
import { offeredInputs, refreshOffer, usePictureOffer } from './pictureOffer'

/** The shell's way of showing a panel on the side, which skips quietly while the editor loads. */
const shell = vi.hoisted(() => ({ revealPanel: vi.fn(async (_id: string) => undefined) }))
vi.mock('@/features/shell/panels', async importOriginal => ({
  ...(await importOriginal<typeof import('@/features/shell/panels')>()),
  revealPanel: shell.revealPanel,
}))

const WALL = 'Textures/Wall.png'
const INPAINT = aiRoleId('image', 'inpaint')
const UPSCALE = aiRoleId('retouch', 'upscale')

/** The flat picture the engine double hands a snapshot: 8 × 4, every pixel green. */
const FLAT: RgbaImage = {
  width: 8,
  height: 4,
  pixels: new Uint8ClampedArray(8 * 4 * 4).map((_, at) => (at % 4 === 1 || at % 4 === 3 ? 255 : 0)),
}

let calls: HostCalls = []
let release = (): void => undefined
/** What the edits asked of the Generator, whose actions stand in here. */
let asked: { name: string; input: unknown }[] = []
/** Whether the Generator stand-in refuses to be prepared. */
let armFails = false
/** What happens to the picture while the Generator is prepared: the person going on with it. */
let whileArmed: () => Promise<unknown> = async () => undefined
/** Whether the editor is loading: `editor.showPanel` refuses then. */
let loading = false

async function act(name: string, input: Record<string, unknown> = {}) {
  const result = await runAction(name, { path: WALL, ...input }, 'mcp')
  if (!result.ok) throw new Error(result.error)
  return result.data
}

const stack = () => {
  const state = canvasEntryOf(WALL)?.state
  if (!state) throw new Error('not held')
  return state
}

const read = async (path: string): Promise<RgbaImage> => decodePng(await projectFs().read(path))

const greyAt = (image: RgbaImage, x: number, y: number): number =>
  image.pixels[(y * image.width + x) * 4] ?? -1

/** A file an offer writes: `.ai/<picture> <what> <its offer's id>.png`. */
const offerFileOf = (what: string) =>
  expect.stringMatching(new RegExp(`^\\.ai/Wall ${what} [0-9a-f]{8}\\.png$`))

/** What the `.ai` folder holds, none before a file is written there. */
const aiFiles = async (): Promise<string[]> =>
  (await projectFs().stat('.ai'))
    ? (await walkFiles(projectFs(), '.ai')).map(file => file.path)
    : []

/** The engine double, `over` standing in for what it answers. */
function hostWith(over: Partial<CanvasHost>): void {
  release()
  const entry = canvasEntryOf(WALL)
  if (!entry) throw new Error('not held')
  release = holdCanvasHost(entry.generation, fakeCanvasHost(calls, over))
}

/** Holds a key for the clouds, or none. */
const keyed = (held: boolean) =>
  useAccounts.setState({
    accounts: held ? [{ id: 'a', name: 'Studio', providerId: 'scenario', active: true }] : [],
  })

beforeAll(() => {
  registerActions(IMAGE_ACTIONS)
  // The Generator's own actions, stood in for: what an edit asks of them is what is checked here.
  registerActions(
    ['generator.prepare', 'generator.aim', 'editor.showPanel'].map(name =>
      defineAction({
        name,
        title: `actions.${name}`,
        description: name,
        input: z.unknown(),
        risk: 'read',
        run: async input => {
          // As the shell does while the editor loads: the panel asked for alone is refused.
          if (name === 'editor.showPanel' && loading) throw new Error('No panel while loading')
          asked.push({ name, input })
          if (name.startsWith('generator.')) await whileArmed()
          if (name.startsWith('generator.') && armFails) throw new Error('The Generator is gone')
          return name === 'generator.prepare' ? { armed: true } : undefined
        },
      }),
    ),
  )
})

beforeEach(async () => {
  stubOffscreenCanvas()
  useProjectStore.setState({ fs: memoryFileSystem({ [WALL]: picture(8, 4) }), roles: {} })
  calls = []
  asked = []
  armFails = false
  whileArmed = async () => undefined
  loading = false
  shell.revealPanel.mockClear()
  keyed(true)
  useModels.setState({ selected: {}, preset: {}, preparations: 0 })
  usePictureOffer.setState({ offer: null })
  await ensurePicture(WALL)
  const entry = canvasEntryOf(WALL)
  if (!entry) throw new Error('not held')
  release = holdCanvasHost(
    entry.generation,
    fakeCanvasHost(calls, {
      flatten: async () => new Uint8Array(encodePng(FLAT)),
      flattenedPixels: () => FLAT,
    }),
  )
  markCanvasReady(entry.generation)
  useFrontDocument.setState({ id: `image:${WALL}` })
})

afterEach(() => {
  vi.unstubAllGlobals()
  release()
  forgetCanvas(WALL)
  useCanvasViews.getState().forget(WALL)
  useFrontDocument.setState({ id: null })
})

describe('Regenerate', () => {
  beforeEach(() =>
    useCanvasViews
      .getState()
      .setSelection(WALL, { kind: 'rect', rect: { x: 2, y: 1, width: 3, height: 2 } }),
  )

  it('writes the flat picture and the selection’s mask, and fills the Generator with them', async () => {
    useModels.setState({ selected: { [INPAINT]: 'model_inpaint' } })
    const answer = await act('image.prepareAiEdit', { edit: 'regenerate' })

    expect(answer).toMatchObject({
      image: offerFileOf('regenerate'),
      mask: offerFileOf('regenerate mask'),
      model: 'model_inpaint',
    })
    const offer = usePictureOffer.getState().offer
    if (!offer?.mask) throw new Error('no mask offered')
    expect(await read(offer.image)).toEqual(FLAT)
    const mask = await read(offer.mask)
    expect([
      greyAt(mask, 0, 0),
      greyAt(mask, 2, 1),
      greyAt(mask, 4, 2),
      greyAt(mask, 5, 2),
    ]).toEqual([0, 255, 255, 0])
    // Its own model and operation, nothing typed over: the form keeps what it holds.
    expect(asked).toEqual([
      {
        name: 'generator.prepare',
        input: { family: 'image', operation: 'inpaint', modelId: 'model_inpaint', parameters: {} },
      },
    ])
    // What the panel then pours into the model's fields, as project files uploaded at submit.
    // The selection kept with it: the result is masked by it, whatever is selected since.
    expect(offer).toMatchObject({
      edit: 'regenerate',
      generation: canvasEntryOf(WALL)?.generation,
      selection: { kind: 'rect', rect: { x: 2, y: 1, width: 3, height: 2 } },
    })
    const fields = [
      field({ key: 'prompt' }),
      field({ key: 'image', kind: 'image' }),
      field({ key: 'mask', kind: 'image', maskFrom: 'image' }),
    ]
    expect(sourcesFor(fields, offeredInputs(offer))).toEqual({
      image: `project:${offer.image}`,
      mask: `project:${offer.mask}`,
    })
    // Nothing of the picture changed: the result comes as a layer, later.
    expect(canvasEntryOf(WALL)?.history.past).toHaveLength(0)
  })

  it('without a model chosen, points the Generator at the operation and picks none', async () => {
    const answer = await act('image.prepareAiEdit', { edit: 'regenerate' })
    expect(answer).toMatchObject({ model: null, image: offerFileOf('regenerate') })
    expect(asked).toEqual([
      { name: 'generator.aim', input: { family: 'image', operation: 'inpaint' } },
    ])
    expect(shell.revealPanel).toHaveBeenCalledWith('generator')
    expect(useModels.getState().selected).toEqual({})
  })

  // The Generator is shown on the side: while the editor loads, the edit is prepared all the same.
  it('prepares while the editor loads, the Generator shown once it can be', async () => {
    loading = true

    expect(await act('image.prepareAiEdit', { edit: 'regenerate' })).toMatchObject({ model: null })
    expect(asked.map(one => one.name)).toEqual(['generator.aim'])
  })

  // A job may not have uploaded the first one's files yet: none is written over.
  it('names each preparation’s files its own', async () => {
    await act('image.prepareAiEdit', { edit: 'regenerate' })
    const first = usePictureOffer.getState().offer?.image
    await act('image.prepareAiEdit', { edit: 'regenerate' })

    expect(usePictureOffer.getState().offer?.image).not.toBe(first)
    expect(await aiFiles()).toHaveLength(4)
  })
})

describe('Extend', () => {
  const margins = { top: 1, right: 2, bottom: 3, left: 4 }

  it('grows the canvas by its margins in one undo step, then masks the border', async () => {
    await act('image.prepareAiEdit', { edit: 'extend', margins })

    expect(stack()).toMatchObject({ width: 14, height: 8 })
    expect(canvasEntryOf(WALL)?.history.past).toHaveLength(1)
    // The crop's own move, on a frame reaching past every edge.
    expect(calls.find(call => call.name === 'cropSurfaces')?.args[0]).toEqual({
      x: -4,
      y: -1,
      width: 14,
      height: 8,
    })
    const offer = usePictureOffer.getState().offer
    if (!offer?.mask) throw new Error('no mask offered')
    const mask = await read(offer.mask)
    expect({ width: mask.width, height: mask.height }).toEqual({ width: 14, height: 8 })
    // The picture handed over is the one grown, composed apart: its border transparent.
    const handed = await read(offer.image)
    expect({ width: handed.width, height: handed.height }).toEqual({ width: 14, height: 8 })
    const alpha = (x: number, y: number) => handed.pixels[(y * 14 + x) * 4 + 3]
    expect([alpha(3, 1), alpha(4, 1), alpha(11, 4), alpha(12, 4)]).toEqual([0, 255, 255, 0])
    expect(offer.prepared).toEqual({
      frame: { x: -4, y: -1, width: 14, height: 8 },
      before: { width: 8, height: 4 },
    })
    expect([
      greyAt(mask, 3, 1),
      greyAt(mask, 4, 1),
      greyAt(mask, 11, 4),
      greyAt(mask, 12, 4),
    ]).toEqual([255, 0, 0, 255])
    expect(asked.map(one => one.name)).toEqual(['generator.aim'])
    expect(shell.revealPanel).toHaveBeenCalledWith('generator')

    await act('image.undo')
    expect(stack()).toMatchObject({ width: 8, height: 4 })
  })

  it('asks for margins, and refuses none or a picture past the largest side', async () => {
    await expect(act('image.prepareAiEdit', { edit: 'extend' })).rejects.toThrow('pass margins')
    const none = { top: 0, right: 0, bottom: 0, left: 0 }
    await expect(act('image.prepareAiEdit', { edit: 'extend', margins: none })).rejects.toThrow(
      'already is that size',
    )
    await expect(
      act('image.prepareAiEdit', { edit: 'extend', margins: { ...none, right: 2041 } }),
    ).rejects.toThrow('outside what a picture holds')
    await expect(act('image.prepareAiEdit', { edit: 'cutout', margins })).rejects.toThrow(
      'margins are extend’s alone',
    )
    expect(stack()).toMatchObject({ width: 8, height: 4 })
  })

  /** Extend failing at one stage, as `fail` makes it: nothing of it is left. */
  async function leavesNothing(fail: () => void, refused: string) {
    fail()
    await expect(act('image.prepareAiEdit', { edit: 'extend', margins })).rejects.toThrow(refused)

    expect(stack()).toMatchObject({ width: 8, height: 4 })
    expect(canvasEntryOf(WALL)?.history.past).toHaveLength(0)
    expect(await aiFiles()).toEqual([])
    expect(usePictureOffer.getState().offer).toBeNull()
  }

  it('leaves the picture as it was when its pixels cannot be read', () =>
    leavesNothing(() => hostWith({ flattenedPixels: () => null }), 'has not finished opening'))

  it('leaves the picture as it was when its files cannot be written', () =>
    leavesNothing(() => {
      // The picture written, its mask refused: the picture's file goes again.
      const fs: FileSystem = projectFs()
      const write = fs.write.bind(fs)
      useProjectStore.setState({
        fs: {
          ...fs,
          write: async (path, bytes) => {
            if (path.includes(' mask ')) throw new Error('The disk is full')
            return write(path, bytes)
          },
        },
      })
    }, 'The disk is full'))

  it('leaves the picture as it was when the Generator cannot be prepared', () =>
    leavesNothing(() => (armFails = true), 'The Generator is gone'))

  it('leaves the picture as it was when it cannot grow', () =>
    leavesNothing(
      () =>
        hostWith({
          flattenedPixels: () => FLAT,
          cropSurfaces: () => {
            throw new Error('No room to grow')
          },
        }),
      'No room to grow',
    ))

  // Grown as it is now, the frame the model was handed would not be its own.
  it('grows nothing when the picture changed size while it was prepared, and says so', async () => {
    whileArmed = () => act('image.resizeCanvas', { width: 10, height: 4 })

    const prepared = runAction(
      'image.prepareAiEdit',
      { path: WALL, edit: 'extend', margins },
      'mcp',
    )

    expect(await prepared).toMatchObject({
      ok: false,
      error: expect.stringContaining('changed size while extend was prepared'),
      toPerson: [i18n.t('imageAi.changedWhilePrepared')],
    })
    expect(stack()).toMatchObject({ width: 10, height: 4 })
    expect(canvasEntryOf(WALL)?.history.past).toHaveLength(1)
    expect(await aiFiles()).toEqual([])
    expect(usePictureOffer.getState().offer).toBeNull()
  })
})

describe('the edits of the whole picture', () => {
  it('hands the flat picture alone, to the retouch chosen for it', async () => {
    useModels.setState({ selected: { [UPSCALE]: 'model_upscale' } })
    expect(await act('image.prepareAiEdit', { edit: 'upscale' })).toMatchObject({
      image: offerFileOf('upscale'),
      mask: null,
    })
    expect(asked[0]?.input).toMatchObject({ family: 'retouch', operation: 'upscale' })
  })
})

describe('what an edit refuses, said where its row is greyed', () => {
  const row = (label: string) => {
    const ai = IMAGE_MENU.entries.find(
      entry => entry.type === 'submenu' && entry.label === 'imageMenu.ai',
    )
    const found =
      ai?.type === 'submenu'
        ? ai.entries.find(entry => 'label' in entry && entry.label === label)
        : null
    if (!found || !('refuses' in found) || !found.refuses) throw new Error(`no row ${label}`)
    return found.refuses
  }

  it('refuses without a key for the operation', async () => {
    keyed(false)
    await expect(act('image.prepareAiEdit', { edit: 'cutout' })).rejects.toThrow('No API key')
    expect(row('imageAi.cutout')()).toBe(i18n.t('imageAi.needs.key'))
  })

  it('refuses Regenerate without a selection', async () => {
    await expect(act('image.prepareAiEdit', { edit: 'regenerate' })).rejects.toThrow(
      'Nothing is selected',
    )
    expect(row('imageAi.regenerate')()).toBe(i18n.t('imageMenu.needs.selection'))
    expect(row('imageAi.cutout')()).toBeNull()
  })

  it('refuses every edit of a float picture, whose light a model would cut', async () => {
    const entry = canvasEntryOf(WALL)
    if (!entry) throw new Error('not held')
    useCanvases.setState(state => ({
      entries: {
        ...state.entries,
        [WALL]: { ...entry, state: { ...entry.state, depth: 'float' } },
      },
    }))
    await expect(act('image.prepareAiEdit', { edit: 'upscale' })).rejects.toThrow('floats')
    expect(refusalAt(WALL, 'aiUpscale')).toBe(i18n.t('imageAi.needs.float'))
    expect(refusalAt(WALL, 'sendPicture')).toBe(i18n.t('imageAi.needs.float'))
    expect(usePictureOffer.getState().offer).toBeNull()
  })

  it('refuses an upscale of a picture already at the largest side, which it could not grow', async () => {
    const entry = canvasEntryOf(WALL)
    if (!entry) throw new Error('not held')
    useCanvases.setState(state => ({
      entries: {
        ...state.entries,
        [WALL]: { ...entry, state: { ...entry.state, width: 2048, height: 512 } },
      },
    }))
    await expect(act('image.prepareAiEdit', { edit: 'upscale' })).rejects.toThrow('2048 pixels')
    expect(row('imageAi.upscale')()).toBe(i18n.t('imageAi.needs.upscaleRoom', { max: 2048 }))
    expect(row('imageAi.cutout')()).toBeNull()
    expect(usePictureOffer.getState().offer).toBeNull()
  })
})

describe('the open picture as a source of the Generator', () => {
  it('writes the picture as it shows, offers it, and takes it back', async () => {
    expect(await act('generator.usePicture', { from: 'picture' })).toEqual({
      offered: { picture: WALL, from: 'picture', image: offerFileOf('picture') },
    })
    const image = usePictureOffer.getState().offer?.image ?? ''
    expect(await read(image)).toEqual(FLAT)
    expect(usePictureOffer.getState().offer).toMatchObject({ edit: null, mask: null })

    await act('generator.usePicture', { from: null })
    expect(usePictureOffer.getState().offer).toBeNull()
  })

  it('hands the active layer alone, laid over a picture of the whole size', async () => {
    const pixels = new Uint8ClampedArray(2 * 1 * 4).fill(255)
    hostWith({
      layerPicture: layerId => ({
        layerId,
        left: 3,
        top: 2,
        image: { width: 2, height: 1, pixels },
        styled: false,
      }),
    })
    await act('generator.usePicture', { from: 'layer' })
    const layer = await read(usePictureOffer.getState().offer?.image ?? '')
    expect({ width: layer.width, height: layer.height }).toEqual({ width: 8, height: 4 })
    const alpha = (x: number, y: number) => layer.pixels[(y * 8 + x) * 4 + 3]
    expect([alpha(2, 2), alpha(3, 2), alpha(4, 2), alpha(5, 2), alpha(3, 1)]).toEqual([
      0, 255, 255, 0, 0,
    ])
  })

  it('refuses a layer with no pixels of its own', async () => {
    runCanvasCommand(WALL, addLayer(groupLayer('group-1', 'Group', [])))
    await expect(act('generator.usePicture', { from: 'layer' })).rejects.toThrow(
      'no pixels of its own to hand a model',
    )
    expect(refusalAt(WALL, 'sendLayer')).toBe(i18n.t('imageAi.needs.pixels'))
  })

  // A group armed since the layer was chosen: its transparent picture would be paid for nothing.
  it('refuses to send a layer that no longer holds pixels of its own', async () => {
    await act('generator.usePicture', { from: 'layer' })
    const image = usePictureOffer.getState().offer?.image ?? ''
    runCanvasCommand(WALL, addLayer(groupLayer('group-1', 'Group', [])))
    const written = await projectFs().read(image)

    const sent = refreshOffer({ image: `project:${image}` })

    await expect(sent).rejects.toBeInstanceOf(RefusalForPerson)
    await expect(sent).rejects.toMatchObject({ toPerson: [i18n.t('imageAi.needs.pixels')] })
    expect(await projectFs().read(image)).toEqual(written)
  })
})
