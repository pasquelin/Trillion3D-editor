import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mergedPictureOf, openRasterStackOf } from '@shared/domain/openRasterFile'
import { decodePng } from '@shared/domain/png'
import { registerActions, runAction } from '@/core/actions/registry'
import type { LayerPixels } from '@/engines/canvas/CanvasEngine'
import { addGuide, addLayer, paintPixels, renameLayer } from '@/engines/canvas/commands'
import { DEFAULT_CANVAS, pixelLayer, type CanvasState } from '@/engines/canvas/canvasState'
import { defaultStyle } from '@/engines/canvas/layerStyles'
import { DOCUMENT_KIND_SPECS } from '@/features/document/documentKinds'
import { saveDocument } from '@/features/shell/Document/closeTab'
import {
  canvasEntryOf,
  canvasSteps,
  forgetCanvas,
  holdCanvas,
  markCanvasReady,
  runCanvasCommand,
} from '@/stores/canvases'
import { canvasViewOf, toolOf, useCanvasViews } from '@/stores/canvasViews'
import { useLogStore } from '@/stores/editor'
import { i18n } from '@/i18n/i18n'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { stubOffscreenCanvas } from '@/testing/offscreenCanvas-fixtures'
import { readText, type FileSystem } from '@/vfs/types'
import type { Size } from '@/engines/core/geometry'
import { IMAGE_ACTIONS } from './actions'
import { fakeCanvasHost, picture } from './canvasHost-fixtures'
import { holdCanvasHost, type CanvasHost } from './canvasHosts'
import { editing } from './actionSupport'
import {
  ensurePicture,
  fittedPicture,
  movePicture,
  needsLayers,
  rereadPicture,
  savePicture,
} from './imageFiles'

const WALL = 'Textures/Wall.png'
const BRICK = 'Textures/Brick.png'
const PHOTO = 'Textures/Photo.jpg'
/** What the engine double hands back as the flatten: the picture as the tab shows it now. */
const FLAT = picture(4, 2, 10)

const spec = DOCUMENT_KIND_SPECS.image

let fs: FileSystem
let releases: (() => void)[] = []
const strokes: { tool: string; points: number }[] = []

/** The engine of a mounted tab, as the save and the actions see it. */
function mountTab(path: string): void {
  const host: CanvasHost = fakeCanvasHost([], {
    flatten: async () => FLAT,
    pixelSnapshots: async (): Promise<LayerPixels[]> =>
      (canvasEntryOf(path)?.state.layers ?? []).map(layer => ({
        layerId: layer.id,
        mask: false,
        data: picture(4, 2, 20),
      })),
    strokeAlong: (points, tool) => {
      strokes.push({ tool, points: points.length })
      return null
    },
  })
  const entry = canvasEntryOf(path)
  if (!entry) throw new Error(`${path} is not held`)
  releases.push(holdCanvasHost(entry.generation, host))
  markCanvasReady(entry.generation)
}

/** A stroke, as the history holds one: the pixels are the engine's, the entry is the patch. */
const stroke = (path: string, id = 'p1') =>
  runCanvasCommand(path, paintPixels(id, { sync: () => undefined, restore: () => true }))

beforeAll(() => registerActions(IMAGE_ACTIONS))

beforeEach(() => {
  // The browser's canvas fills a new picture; jsdom has none.
  stubOffscreenCanvas()
  fs = memoryFileSystem({ [WALL]: picture(4, 2), [PHOTO]: picture(3, 3) })
  useProjectStore.setState({ fs, roles: {} })
  strokes.length = 0
})

afterEach(() => {
  vi.unstubAllGlobals()
  for (const release of releases) release()
  releases = []
  forgetCanvas(WALL)
  forgetCanvas(PHOTO)
  forgetCanvas('Textures/Photo.png')
  forgetCanvas(BRICK)
  for (const path of [WALL, BRICK, PHOTO, 'Textures/Photo.png'])
    useCanvasViews.getState().forget(path)
  vi.useRealTimers()
})

describe('opening a picture', () => {
  it('holds a PNG as one layer the size of the picture, clean, with its own bytes as pixels', async () => {
    await ensurePicture(WALL)

    const entry = canvasEntryOf(WALL)
    expect(entry?.state).toMatchObject({ width: 4, height: 2, activeLayerId: 'layer-1' })
    expect(entry?.state.layers.map(layer => layer.name)).toEqual(['Wall'])
    expect(entry?.pixels[0]?.data).toEqual(picture(4, 2))
    expect(spec.held?.()).toContain(WALL)
    expect(spec.dirty?.is(WALL)).toBe(false)
  })

  it('lets the bytes it read go once the engine holds them', async () => {
    await ensurePicture(WALL)
    mountTab(WALL)

    expect(canvasEntryOf(WALL)).toMatchObject({ ready: true, pixels: [] })
  })

  it('reads the file once when two callers ask at the same time', async () => {
    const read = vi.spyOn(fs, 'read')
    await Promise.all([ensurePicture(WALL), ensurePicture(WALL)])

    expect(read.mock.calls.filter(([path]) => path === WALL)).toHaveLength(1)
  })
})

describe('the unsaved state', () => {
  it('is modified once a stroke lands, and clean again once it is undone', async () => {
    await ensurePicture(WALL)
    stroke(WALL)
    expect(spec.dirty?.is(WALL)).toBe(true)

    canvasSteps.undo(WALL)

    expect(spec.dirty?.is(WALL)).toBe(false)
  })

  it('lets the edits go on discard: the file is read again on the next opening', async () => {
    await ensurePicture(WALL)
    stroke(WALL)

    spec.discard?.(WALL)

    expect(spec.held?.()).not.toContain(WALL)
  })

  it('jumps along the history the Undo History panel shows', async () => {
    await ensurePicture(WALL)
    stroke(WALL, 'p1')
    stroke(WALL, 'p2')

    spec.history?.jump(WALL, 0)

    expect(canvasEntryOf(WALL)?.history.future).toHaveLength(2)
  })
})

describe('a picture whose file moves', () => {
  it('takes its stack, history, unsaved state, view and engine to the new path', async () => {
    await ensurePicture(WALL)
    mountTab(WALL)
    stroke(WALL)
    useCanvasViews.getState().setTool(WALL, 'eraser')

    spec.move?.(WALL, BRICK)

    expect(canvasEntryOf(WALL)).toBeNull()
    expect(canvasEntryOf(BRICK)?.history.past).toHaveLength(1)
    expect(spec.dirty?.is(BRICK)).toBe(true)
    expect(toolOf(useCanvasViews.getState(), BRICK).armed).toBe('eraser')
    // The engine is the same one, found under the new path: the strokes it holds are not lost.
    await runAction('image.save', { path: BRICK })
    expect(await fs.read(BRICK)).toEqual(FLAT)
  })

  // A Content Browser rename takes the picture along with no reading of the file: its one layer
  // is still named as it was read, which the save took for a name of its own, kept in a `.ora`.
  it('saves flat after a rename, its layer named as it was read, with no .ora', async () => {
    await ensurePicture(WALL)
    mountTab(WALL)
    stroke(WALL)
    await fs.write(BRICK, await fs.read(WALL))
    await fs.remove(WALL)

    spec.move?.(WALL, BRICK)
    await runAction('image.save', { path: BRICK })

    expect(await fs.read(BRICK)).toEqual(FLAT)
    expect(await fs.stat('Textures/Brick.ora')).toBeNull()
  })
})

describe('saving a PNG', () => {
  it('writes the flattened picture over the file, and is clean after', async () => {
    await ensurePicture(WALL)
    mountTab(WALL)
    stroke(WALL)

    expect(await saveDocument('image', WALL, 'ui')).toEqual({ saved: true, path: WALL })

    expect(await fs.read(WALL)).toEqual(FLAT)
    expect(spec.dirty?.is(WALL)).toBe(false)
    expect(await fs.stat('Textures/Wall.ora')).toBeNull()
  })

  // ⌘S twice at once, or an agent's save during a person's: the first one done let go of the
  // file while the second was still writing it, and that write was read back over the tab.
  it('keeps the file its own while a second save of it is still writing', async () => {
    await ensurePicture(WALL)
    mountTab(WALL)
    stroke(WALL)
    const gates: (() => void)[] = []
    const write = fs.write
    vi.spyOn(fs, 'write').mockImplementation(async (path, data) => {
      if (path === WALL) await new Promise<void>(resolve => gates.push(resolve))
      return write(path, data)
    })

    const first = savePicture(WALL)
    const second = savePicture(WALL)
    await vi.waitFor(() => expect(gates).toHaveLength(2))
    gates[0]?.()
    await first
    const generation = canvasEntryOf(WALL)?.generation
    await rereadPicture(WALL)

    expect(canvasEntryOf(WALL)?.generation).toBe(generation)
    gates[1]?.()
    await second
  })

  it('writes nothing when nothing is unsaved', async () => {
    await ensurePicture(WALL)
    mountTab(WALL)

    const result = await runAction('image.save', { path: WALL })

    expect(result).toEqual({ ok: true, data: { path: WALL, written: false } })
    expect(await fs.read(WALL)).toEqual(picture(4, 2))
  })

  it('keeps the layers in an .ora beside it when a PNG cannot hold them', async () => {
    await ensurePicture(WALL)
    const { state } = canvasEntryOf(WALL) ?? { state: null }
    if (!state) throw new Error('not held')
    holdCanvas(WALL, { ...state, layers: [...state.layers, pixelLayer('ink', 'Ink')] }, [])
    mountTab(WALL)
    stroke(WALL)

    await saveDocument('image', WALL, 'ui')

    const container = await fs.read('Textures/Wall.ora')
    expect(openRasterStackOf(container).nodes.map(node => node.name)).toEqual(['Ink', 'Wall'])
    expect(mergedPictureOf(container)).toEqual(FLAT)
    expect(await fs.read(WALL)).toEqual(FLAT)
  })

  it('reopens the PNG with the layers its .ora keeps', async () => {
    await ensurePicture(WALL)
    const { state } = canvasEntryOf(WALL) ?? { state: null }
    if (!state) throw new Error('not held')
    holdCanvas(WALL, { ...state, layers: [...state.layers, pixelLayer('ink', 'Ink')] }, [])
    mountTab(WALL)
    stroke(WALL)
    await saveDocument('image', WALL, 'ui')
    forgetCanvas(WALL)

    await ensurePicture(WALL)

    const entry = canvasEntryOf(WALL)
    expect(entry?.state.layers.map(layer => layer.id)).toEqual(['layer-1', 'ink'])
    expect(entry?.pixels.map(one => one.layerId).sort()).toEqual(['ink', 'layer-1'])
  })

  it('removes the layers file its last save wrote once a save is flat again', async () => {
    await ensurePicture(WALL)
    runCanvasCommand(WALL, addGuide({ id: 'g', axis: 'x', position: 2 }))
    mountTab(WALL)
    await saveDocument('image', WALL, 'ui')
    expect(await fs.stat('Textures/Wall.ora')).not.toBeNull()

    canvasSteps.undo(WALL)
    await saveDocument('image', WALL, 'ui')

    expect(await fs.stat('Textures/Wall.ora')).toBeNull()
  })

  // Written again, the same picture sent every material wearing it to load it again.
  it('writes the PNG again only when its flatten or the file changed, the layers each time', async () => {
    await ensurePicture(WALL)
    runCanvasCommand(WALL, addGuide({ id: 'g', axis: 'x', position: 2 }))
    mountTab(WALL)
    await saveDocument('image', WALL, 'ui')
    const write = vi.spyOn(fs, 'write')
    const written = () => write.mock.calls.map(([path]) => path)

    runCanvasCommand(WALL, addGuide({ id: 'h', axis: 'y', position: 1 }))
    await saveDocument('image', WALL, 'ui')
    expect(written()).toEqual(['Textures/Wall.ora'])

    // Painted over from outside since: the save puts the picture back.
    await fs.write(WALL, picture(40, 20, 99))
    write.mockClear()
    runCanvasCommand(WALL, addGuide({ id: 'i', axis: 'y', position: 0 }))
    await saveDocument('image', WALL, 'ui')
    expect(written()).toEqual([WALL, 'Textures/Wall.ora'])
    expect(await fs.read(WALL)).toEqual(FLAT)
  })

  it('leaves a layers file that describes another picture alone', async () => {
    const foreign = new Uint8Array([1, 2, 3])
    await fs.write('Textures/Wall.ora', foreign)
    await ensurePicture(WALL)
    mountTab(WALL)
    stroke(WALL)

    await saveDocument('image', WALL, 'ui')

    expect(await fs.read('Textures/Wall.ora')).toEqual(foreign)
  })

  it('waits for the picture to finish opening before it writes anything', async () => {
    await ensurePicture(WALL)
    const entry = canvasEntryOf(WALL)
    if (!entry) throw new Error('not held')
    const host: CanvasHost = fakeCanvasHost([], { flatten: async () => FLAT })
    releases.push(holdCanvasHost(entry.generation, host))
    stroke(WALL)

    const saving = runAction('image.save', { path: WALL })
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(await fs.read(WALL)).toEqual(picture(4, 2))

    markCanvasReady(entry.generation)
    expect((await saving).ok).toBe(true)
    expect(await fs.read(WALL)).toEqual(FLAT)
  })

  it('never writes a picture that does not finish opening', async () => {
    vi.useFakeTimers()
    await ensurePicture(WALL)
    stroke(WALL)

    const saving = runAction('image.save', { path: WALL })
    await vi.advanceTimersByTimeAsync(30_000)

    expect(await saving).toMatchObject({ ok: false })
    expect(await fs.read(WALL)).toEqual(picture(4, 2))
  })

  it('opens the PNG flat when it was painted over since its .ora was written', async () => {
    await ensurePicture(WALL)
    runCanvasCommand(WALL, addGuide({ id: 'g', axis: 'x', position: 2 }))
    mountTab(WALL)
    await saveDocument('image', WALL, 'ui')
    forgetCanvas(WALL)
    await fs.write(WALL, picture(4, 2, 99))

    await ensurePicture(WALL)

    expect(canvasEntryOf(WALL)?.state.guides).toEqual([])
  })
})

describe('saving a picture that is not a PNG', () => {
  // Left naming the JPEG, the scene went on showing it: the edits were in the PNG nobody wore.
  it('has what wore the source wear the PNG, the source kept', async () => {
    const scene = JSON.stringify({ actors: [{ material: { map: PHOTO } }] })
    await fs.write('Scenes/Main.scene.json', scene)
    await ensurePicture(PHOTO)
    mountTab(PHOTO)
    stroke(PHOTO)

    await saveDocument('image', PHOTO, 'ui')

    const rewritten = await readText(fs, 'Scenes/Main.scene.json')
    expect(rewritten).toContain('Textures/Photo.png')
    expect(rewritten).not.toContain(PHOTO)
    expect(await fs.read(PHOTO)).toEqual(picture(3, 3))
    expect(
      useLogStore
        .getState()
        .entries.map(entry => entry.text)
        .join('\n'),
    ).toContain(i18n.t('image.repointed', { count: 1, source: PHOTO, path: 'Textures/Photo.png' }))
  })

  it('writes a PNG beside it, leaves the source alone, and says where the work went', async () => {
    await ensurePicture(PHOTO)
    mountTab(PHOTO)
    stroke(PHOTO)

    const result = await runAction('image.save', { path: PHOTO })

    expect(result).toMatchObject({
      ok: true,
      data: { path: 'Textures/Photo.png', png: 'Textures/Photo.png', written: true },
    })
    expect(await fs.read('Textures/Photo.png')).toEqual(FLAT)
    expect(canvasEntryOf('Textures/Photo.png')).not.toBeNull()
    expect(await fs.read(PHOTO)).toEqual(picture(3, 3))
    // The tab follows the new file: what was held of the source goes with it.
    expect(canvasEntryOf(PHOTO)).toBeNull()
    expect(useLogStore.getState().entries[0]?.text).toContain('Textures/Photo.png')
  })

  // What ⌘S and a close's Save run: the kind's action, gone where its answer says.
  it('is saved by its kind as by its action, answering the PNG it now lives at', async () => {
    await ensurePicture(PHOTO)
    mountTab(PHOTO)
    stroke(PHOTO)

    expect(await saveDocument('image', PHOTO, 'ui')).toEqual({
      saved: true,
      path: 'Textures/Photo.png',
    })
    expect(spec.dirty?.is('Textures/Photo.png')).toBe(false)
  })

  it('takes its history, tool and view to the PNG it wrote, clean there', async () => {
    const png = 'Textures/Photo.png'
    await ensurePicture(PHOTO)
    mountTab(PHOTO)
    stroke(PHOTO)
    useCanvasViews.getState().setTool(PHOTO, 'eraser')
    useCanvasViews.getState().setView(PHOTO, { rulers: false })

    await runAction('image.save', { path: PHOTO })

    expect(spec.dirty?.is(png)).toBe(false)
    expect(toolOf(useCanvasViews.getState(), png).armed).toBe('eraser')
    expect(canvasViewOf(useCanvasViews.getState(), png).rulers).toBe(false)
    expect(useCanvasViews.getState().sessions[PHOTO]).toBeUndefined()
    // ⌘Z after ⌘S undoes the stroke the save wrote, and the PNG is modified again.
    expect(canvasSteps.undo(png)).toBe('moved')
    expect(spec.dirty?.is(png)).toBe(true)
  })

  it('writes an edit where the picture went when a save beside moved it during its wait', async () => {
    const png = 'Textures/Photo.png'
    await ensurePicture(PHOTO)
    const entry = canvasEntryOf(PHOTO)
    if (!entry) throw new Error('not held')
    releases.push(holdCanvasHost(entry.generation, fakeCanvasHost([])))

    const pending = editing(PHOTO).then(edit =>
      edit.step(() => renameLayer('layer-1', 'Moved'), 'refused'),
    )
    movePicture(PHOTO, png)
    markCanvasReady(entry.generation)
    await pending

    expect(canvasEntryOf(png)?.state.layers[0]?.name).toBe('Moved')
    expect(canvasEntryOf(PHOTO)).toBeNull()
  })

  // Not held yet when asked: its reading did not exist, and every path read after the wait was
  // the first one — the edit refused as « not open », the stroke reported on a path gone.
  it('follows a picture opened by the action itself when a save beside moves it during the load', async () => {
    const png = 'Textures/Photo.png'
    const moveOnceHeld = async () => {
      await vi.waitFor(() => expect(canvasEntryOf(PHOTO)).not.toBeNull())
      const entry = canvasEntryOf(PHOTO)
      if (!entry) throw new Error('not held')
      releases.push(holdCanvasHost(entry.generation, fakeCanvasHost([])))
      movePicture(PHOTO, png)
      markCanvasReady(entry.generation)
    }

    const edited = editing(PHOTO).then(edit => {
      edit.step(() => renameLayer('layer-1', 'Moved'), 'refused')
      return edit.at()
    })
    await moveOnceHeld()

    expect(await edited).toBe(png)
    expect(canvasEntryOf(png)?.state.layers[0]?.name).toBe('Moved')

    forgetCanvas(png)
    const stroked = runAction('image.paintStroke', { path: PHOTO, points: [{ x: 1, y: 1 }] })
    await moveOnceHeld()

    expect(await stroked).toMatchObject({ ok: true, data: { path: png } })
  })

  // A rename landing while the save waited: read at the path asked, it failed as « not open », or
  // wrote the PNG back where nothing holds it.
  it('saves where a rename took the picture during the save', async () => {
    await ensurePicture(WALL)
    mountTab(WALL)
    const entry = canvasEntryOf(WALL)
    if (!entry) throw new Error('not held')
    releases.push(
      holdCanvasHost(
        entry.generation,
        fakeCanvasHost([], {
          flatten: async () => {
            await fs.write(BRICK, await fs.read(WALL))
            await fs.remove(WALL)
            movePicture(WALL, BRICK)
            return FLAT
          },
        }),
      ),
    )
    stroke(WALL)

    const result = await runAction('image.save', { path: WALL })

    expect(result).toMatchObject({ ok: true, data: { path: BRICK, png: BRICK } })
    expect(await fs.read(BRICK)).toEqual(FLAT)
    expect(await fs.stat(WALL)).toBeNull()
    expect(spec.dirty?.is(BRICK)).toBe(false)
  })

  // A tab already stands on the PNG: the picture stays where it was, unsaved, and says so.
  it('answers the source, still unsaved, when its tab cannot follow the PNG it wrote', async () => {
    const png = 'Textures/Photo.png'
    holdCanvas(png, DEFAULT_CANVAS, [])
    await ensurePicture(PHOTO)
    mountTab(PHOTO)
    stroke(PHOTO)

    const result = await runAction('image.save', { path: PHOTO })

    expect(result).toMatchObject({ ok: true, data: { path: PHOTO, png } })
    expect(await fs.read(png)).toEqual(FLAT)
    expect(spec.dirty?.is(PHOTO)).toBe(true)
    expect(useLogStore.getState().entries[0]).toMatchObject({ level: 'warn' })
  })

  it('says which files a save will write, under the name it will find free', async () => {
    await fs.write('Textures/Photo.png', picture(1, 1))
    await ensurePicture(PHOTO)
    const { state } = canvasEntryOf(PHOTO) ?? { state: null }
    if (!state) throw new Error('not held')
    holdCanvas(PHOTO, { ...state, layers: [...state.layers, pixelLayer('ink', 'Ink')] }, [])

    const result = await runAction('image.get', { path: PHOTO })

    expect(result).toMatchObject({
      data: { savesTo: 'Textures/Photo 2.png', layersFile: 'Textures/Photo 2.ora' },
    })
  })

  // A picture not open is its file, and the whole `.ora` beside a PNG: read once for both answers.
  it('reads a picture not open once to say what it is and where a save goes', async () => {
    const read = vi.spyOn(fs, 'read')

    const result = await runAction('image.get', { path: PHOTO })

    expect(result).toMatchObject({ ok: true, data: { width: 3, savesTo: 'Textures/Photo.png' } })
    expect(read.mock.calls.filter(([path]) => path === PHOTO)).toHaveLength(1)
  })

  it('never writes over a PNG that already sits under that name', async () => {
    await fs.write('Textures/Photo.png', picture(1, 1))
    await ensurePicture(PHOTO)
    mountTab(PHOTO)
    stroke(PHOTO)

    const result = await runAction('image.save', { path: PHOTO })

    expect(result).toMatchObject({ data: { path: 'Textures/Photo 2.png' } })
    expect(await fs.read('Textures/Photo.png')).toEqual(picture(1, 1))
  })
})

describe('the file written from outside', () => {
  it('is read again when nothing is unsaved, its engine rebuilt on it', async () => {
    await ensurePicture(WALL)
    const before = canvasEntryOf(WALL)?.generation ?? 0
    await fs.write(WALL, picture(8, 8))

    await rereadPicture(WALL)

    expect(canvasEntryOf(WALL)?.state).toMatchObject({ width: 8, height: 8 })
    expect(canvasEntryOf(WALL)?.generation).toBe(before + 1)
  })

  it('leaves unsaved work alone', async () => {
    await ensurePicture(WALL)
    stroke(WALL)
    await fs.write(WALL, picture(8, 8))

    await rereadPicture(WALL)

    expect(canvasEntryOf(WALL)?.state.width).toBe(4)
  })
})

describe('a picture past the largest side', () => {
  const BIG = 'Textures/Big.png'
  /** 2100 × 50, reduced to fit 2048 a side: its proportions kept, 50 × 2048 / 2100 ≈ 49. */
  const REDUCED = { width: 2048, height: 49 }

  /** Where its first save writes it, beside it: its name and the largest side. */
  const COPY = 'Textures/Big-2048.png'
  const COPY_LAYERS = 'Textures/Big-2048.ora'

  beforeEach(() => fs.write(BIG, picture(2100, 50)))
  afterEach(() => {
    for (const path of [BIG, COPY, 'Textures/Big-2048 2.png']) {
      forgetCanvas(path)
      useCanvasViews.getState().forget(path)
    }
  })

  /** Big opened reduced, its tab mounted, one stroke on it. */
  async function reducedAndPainted(): Promise<void> {
    await runAction('image.open', { path: BIG, reduce: true }, 'mcp')
    mountTab(BIG)
    stroke(BIG)
  }

  it('is refused as it opens, saying its size, the limit, and how to open it reduced', async () => {
    const result = await runAction('image.open', { path: BIG }, 'mcp')

    expect(result).toMatchObject({
      ok: false,
      error: expect.stringContaining(`${BIG} is 2100 × 50`),
      toPerson: [i18n.t('image.tooLarge', { width: 2100, height: 50, max: 2048 })],
    })
    expect(result.ok || result.error).toContain(`image.open { path: "${BIG}", reduce: true }`)
    expect(canvasEntryOf(BIG)).toBeNull()
  })

  it('opens reduced when asked, decoded at the size that fits, unsaved, its file untouched', async () => {
    expect(await runAction('image.open', { path: BIG, reduce: true }, 'mcp')).toMatchObject({
      ok: true,
    })

    const entry = canvasEntryOf(BIG)
    expect(entry?.state).toMatchObject(REDUCED)
    expect(decodePng(entry?.pixels[0]?.data ?? new Uint8Array())).toMatchObject(REDUCED)
    expect(spec.dirty?.is(BIG)).toBe(true)
    expect(await fs.read(BIG)).toEqual(picture(2100, 50))
  })

  // Saved over itself, the picture lost its full size for good: the author's rule is a new file.
  it('is saved flat as a new picture beside it, followed there, its own file untouched', async () => {
    await reducedAndPainted()
    useLogStore.setState({ entries: [] })

    expect(await runAction('image.save', { path: BIG }, 'mcp')).toMatchObject({
      ok: true,
      data: { path: COPY, png: COPY, layers: null, written: true },
    })
    expect(await fs.read(COPY)).toEqual(FLAT)
    expect(await fs.stat(COPY_LAYERS)).toBeNull()
    expect(await fs.read(BIG)).toEqual(picture(2100, 50))
    expect(canvasEntryOf(BIG)).toBeNull()
    expect(spec.dirty?.is(COPY)).toBe(false)
    expect(useLogStore.getState().entries.map(entry => entry.text)).toContain(
      i18n.t('image.savedReduced', { source: BIG, path: COPY, max: 2048 }),
    )
  })

  it('is said, before its save, to save beside', async () => {
    await runAction('image.open', { path: BIG, reduce: true }, 'mcp')

    expect(await runAction('image.get', { path: BIG }, 'mcp')).toMatchObject({
      data: { savesTo: COPY, layersFile: null },
    })
  })

  it('stays flat at its next save, over the new picture, its layer named as it was read', async () => {
    await reducedAndPainted()
    await runAction('image.save', { path: BIG }, 'mcp')
    stroke(COPY)

    expect(await runAction('image.save', { path: COPY }, 'mcp')).toMatchObject({
      data: { path: COPY, layers: null },
    })
    expect(await fs.stat(COPY_LAYERS)).toBeNull()
  })

  it('is saved in layers as a new pair beside it, the original and its .ora untouched', async () => {
    const container = await savedInLayers()
    await ensurePicture(BIG, true)
    mountTab(BIG)
    runCanvasCommand(BIG, addLayer(pixelLayer('ink', 'Ink')))

    expect(await runAction('image.save', { path: BIG }, 'mcp')).toMatchObject({
      data: { path: COPY, png: COPY, layers: COPY_LAYERS },
    })
    expect(openRasterStackOf(await fs.read(COPY_LAYERS)).nodes).toHaveLength(2)
    expect(await fs.read('Textures/Big.ora')).toEqual(container)
    expect(await fs.read(BIG)).toEqual(picture(2100, 50, 30))
  })

  it('takes the next name free when its reduced name, or the .ora beside it, is taken', async () => {
    await fs.write(COPY, picture(1, 1))
    await fs.write('Textures/Big-2048 2.ora', picture(1, 1))
    await reducedAndPainted()

    expect(await runAction('image.save', { path: BIG }, 'mcp')).toMatchObject({
      data: { path: 'Textures/Big-2048 3.png' },
    })
    expect(await fs.read(COPY)).toEqual(picture(1, 1))
    expect(await fs.read(BIG)).toEqual(picture(2100, 50))
    forgetCanvas('Textures/Big-2048 3.png')
  })

  // The tab read it whole as an agent asked it reduced: both shared the first reading, and the
  // agent was refused, or held a picture reduced where it asked for it whole.
  it('is read for each caller as asked, whole then reduced at once', async () => {
    const whole = ensurePicture(BIG)
    const reduced = ensurePicture(BIG, true)

    await expect(whole).rejects.toThrow('2100 × 50')
    await reduced
    expect(canvasEntryOf(BIG)?.state).toMatchObject(REDUCED)
  })

  it('is read for each caller as asked, reduced then whole at once', async () => {
    const reduced = ensurePicture(BIG, true)
    const whole = ensurePicture(BIG)

    await reduced
    await expect(whole).rejects.toThrow('2100 × 50')
    expect(canvasEntryOf(BIG)?.state).toMatchObject(REDUCED)
  })

  it('is held once when it fits, asked whole and reduced at once, what was done meanwhile kept', async () => {
    // The reduced reading's file read waits until the whole one is held and painted on.
    let open: () => void = () => undefined
    const gate = new Promise<void>(resolve => (open = resolve))
    const read = fs.read.bind(fs)
    vi.spyOn(fs, 'read').mockImplementationOnce(async path => (await gate, read(path)))
    const reduced = ensurePicture(WALL, true)
    await ensurePicture(WALL)
    const generation = canvasEntryOf(WALL)?.generation
    stroke(WALL)

    open()
    await reduced

    expect(canvasEntryOf(WALL)?.generation).toBe(generation)
    expect(spec.dirty?.is(WALL)).toBe(true)
  })

  /** Big saved in layers at its own size, 2100 × 50, then let go: its `.ora`'s bytes. */
  async function savedInLayers(): Promise<Uint8Array> {
    await ensurePicture(BIG, true)
    const { state } = canvasEntryOf(BIG) ?? { state: null }
    if (!state) throw new Error('not held')
    holdCanvas(
      BIG,
      { ...state, width: 2100, height: 50, layers: [...state.layers, pixelLayer('ink', 'Ink')] },
      [],
    )
    const flat = picture(2100, 50, 30)
    releases.push(
      holdCanvasHost(
        canvasEntryOf(BIG)?.generation ?? 0,
        fakeCanvasHost([], {
          flatten: async () => flat,
          pixelSnapshots: async () =>
            ['layer-1', 'ink'].map(layerId => ({ layerId, mask: false, data: picture(4, 2) })),
        }),
      ),
    )
    markCanvasReady(canvasEntryOf(BIG)?.generation ?? 0)
    stroke(BIG)
    await saveDocument('image', BIG, 'ui')
    const container = await fs.read('Textures/Big.ora')
    forgetCanvas(BIG)
    return container
  }

  it('is refused layered too, and opens reduced as the picture it shows, its .ora left alone', async () => {
    const container = await savedInLayers()

    await expect(ensurePicture(BIG)).rejects.toThrow('2100 × 50')
    await ensurePicture(BIG, true)

    expect(canvasEntryOf(BIG)?.state).toMatchObject({ ...REDUCED, layers: [{ name: 'Big' }] })
    expect(spec.dirty?.is(BIG)).toBe(true)
    expect(await fs.read('Textures/Big.ora')).toEqual(container)
  })

  // Its .ora holds every layer at the file's own size: a flat save took it for the stale layers of
  // the picture, and away.
  it('saved reduced, flat, leaves its PNG and its .ora as they are, at its first save and after', async () => {
    const container = await savedInLayers()
    await ensurePicture(BIG, true)
    mountTab(BIG)

    expect(await runAction('image.save', { path: BIG }, 'mcp')).toMatchObject({ ok: true })
    stroke(COPY)
    expect(await runAction('image.save', { path: COPY }, 'mcp')).toMatchObject({ ok: true })

    expect(await fs.read(BIG)).toEqual(picture(2100, 50, 30))
    expect(await fs.read('Textures/Big.ora')).toEqual(container)
  })

  // Decoded from the bytes read for its header: the engine loads nothing more.
  it('is decoded reduced for a layer born from it, and one that fits as it is', async () => {
    expect(await fittedPicture(BIG)).toMatchObject(REDUCED)
    expect(await fittedPicture(WALL)).toMatchObject({ width: 4, height: 2 })
  })

  // A GIF or an AVIF says no size a header reader knows: it loaded whole, a 4000 px one past it.
  it('is reduced once decoded when its header does not say its size', async () => {
    const ANIMATED = 'Textures/Wide.gif'
    await fs.write(ANIMATED, new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]))
    const closed: number[] = []
    /** The browser's decode: 4000 × 1000 from the file, resized from a bitmap when asked. */
    const decode = async (from: Blob | Size, options?: ImageBitmapOptions) => {
      const size = from instanceof Blob ? { width: 4000, height: 1000 } : from
      const width = options?.resizeWidth ?? size.width
      return {
        width,
        height: options?.resizeHeight ?? size.height,
        close: () => closed.push(width),
      }
    }
    vi.stubGlobal('createImageBitmap', decode)

    expect(await fittedPicture(ANIMATED)).toMatchObject({ width: 2048, height: 512 })
    expect(closed).toEqual([4000])
  })

  it('written from outside past it, is read again reduced, unsaved, and said', async () => {
    await ensurePicture(WALL)
    useLogStore.setState({ entries: [] })
    await fs.write(WALL, picture(2100, 50))

    await rereadPicture(WALL)

    expect(canvasEntryOf(WALL)?.state).toMatchObject(REDUCED)
    expect(spec.dirty?.is(WALL)).toBe(true)
    expect(useLogStore.getState().entries.map(entry => entry.text)).toContain(
      i18n.t('image.rereadReduced', { path: WALL, width: 2100, height: 50, max: 2048 }),
    )
  })
})

describe('what a PNG cannot hold', () => {
  const flat = { ...pixelLayer('a', 'Wall') }
  const needs = (state: CanvasState) => needsLayers(state, 'Wall')

  it('is nothing for one plain layer named after its file', () => {
    expect(needs({ ...stack(), layers: [flat] })).toBe(false)
  })

  it('is a second layer, a hidden or moved one, or a guide', () => {
    expect(needs({ ...stack(), layers: [flat, pixelLayer('b', 'B')] })).toBe(true)
    expect(needs({ ...stack(), layers: [{ ...flat, visible: false }] })).toBe(true)
    const moved = { ...flat, transform: { ...flat.transform, x: 3 } }
    expect(needs({ ...stack(), layers: [moved] })).toBe(true)
    expect(needs({ ...stack(), guides: [{ id: 'g', axis: 'y', position: 1 }] })).toBe(true)
  })

  // The PNG holds what the styles draw, but reopened alone it would give them back as pixels.
  it('is a layer style, even one switched off', () => {
    const shadow = { ...defaultStyle('dropShadow'), enabled: false }
    expect(needs({ ...stack(), layers: [{ ...flat, styles: { dropShadow: shadow } }] })).toBe(true)
  })

  it('is a lock or a name of its own: reopening would lose them', () => {
    const locked = { ...flat, locked: { pixels: false, position: true, alpha: false } }
    expect(needs({ ...stack(), layers: [locked] })).toBe(true)
    expect(needs({ ...stack(), layers: [{ ...flat, name: 'Background' }] })).toBe(true)
  })

  function stack(): CanvasState {
    return { ...DEFAULT_CANVAS, width: 4, height: 2, layers: [flat], activeLayerId: 'a' }
  }
})

describe('the image actions', () => {
  it('creates a PNG of the size and fill asked for, and holds it', async () => {
    const result = await runAction('image.create', {
      name: 'Sky',
      folder: 'Textures',
      width: 3,
      height: 2,
      background: '#00ff00',
    })

    expect(result).toMatchObject({ ok: true, data: { path: 'Textures/Sky.png', width: 3 } })
    const made = decodePng(await fs.read('Textures/Sky.png'))
    expect([...made.pixels.slice(0, 4)]).toEqual([0, 255, 0, 255])
    forgetCanvas('Textures/Sky.png')
  })

  it('starts from a template, named after it, what is given overriding it', async () => {
    const normal = await runAction('image.create', { template: 'normal', folder: 'Textures' })
    expect(normal).toMatchObject({ ok: true, data: { width: 1024, height: 1024 } })
    const path = (normal.ok && (normal.data as { path: string }).path) || '' // as: image.create answers its path
    expect(path).toMatch(/^Textures\/.+\.png$/)
    expect([...decodePng(await fs.read(path)).pixels.slice(0, 4)]).toEqual([128, 128, 255, 255])
    forgetCanvas(path)

    const sky = await runAction('image.create', { name: 'Dawn', template: 'sky', width: 8 })
    expect(sky).toMatchObject({ ok: true, data: { width: 8, height: 1024 } })
    forgetCanvas((sky.ok && (sky.data as { path: string }).path) || '') // as: image.create answers its path
  })

  it('paints a stroke through the tab’s engine with the brush named, as one undo step', async () => {
    await ensurePicture(WALL)
    mountTab(WALL)

    const result = await runAction('image.paintStroke', {
      path: WALL,
      points: [
        { x: 0, y: 0 },
        { x: 3, y: 1 },
      ],
      tool: 'pencil',
    })

    expect(result.ok).toBe(true)
    expect(strokes).toEqual([{ tool: 'pencil', points: 2 }])
  })

  it('refuses a point far past the picture before a single dab is laid', async () => {
    await ensurePicture(WALL)
    mountTab(WALL)

    const outside = await runAction('image.paintStroke', {
      path: WALL,
      points: [{ x: 1e9, y: 0 }],
    })
    const pastTheEdge = await runAction('image.paintStroke', {
      path: WALL,
      points: [{ x: 200, y: 0 }],
      size: 10,
    })

    expect(outside.ok).toBe(false)
    expect(pastTheEdge).toMatchObject({
      ok: false,
      error: expect.stringContaining('x from -10 to 14'),
    })
    expect(strokes).toEqual([])
  })

  it('refuses a stroke that would lay more dabs than one call lays, and says how many it may', async () => {
    // Two rows are enough to zigzag across: a tall picture only made the test slow to encode.
    await fs.write(WALL, picture(2048, 2))
    await ensurePicture(WALL)
    mountTab(WALL)
    const zigzag = Array.from({ length: 40 }, (_, at) => ({ x: at % 2 ? 2048 : 0, y: at % 2 }))

    const result = await runAction('image.paintStroke', { path: WALL, points: zigzag, size: 1 })

    expect(result).toMatchObject({ ok: false, error: expect.stringContaining('more than 50000') })
    expect(strokes).toEqual([])
  })

  it('erases with the eraser, whatever the tab has armed', async () => {
    await ensurePicture(WALL)
    mountTab(WALL)

    await runAction('image.erase', { path: WALL, points: [{ x: 1, y: 1 }] })

    expect(strokes).toEqual([{ tool: 'eraser', points: 1 }])
  })

  it('arms a tool and sets the brush, one notch larger on resize', async () => {
    await ensurePicture(WALL)
    await runAction('image.setTool', { path: WALL, tool: 'brush', size: 10, color: '#336699' })
    await runAction('image.setTool', { path: WALL, resize: 'larger' })

    const held = toolOf(useCanvasViews.getState(), WALL)
    expect(held.armed).toBe('brush')
    expect(held.brush.size).toBe(14)
    expect(held.brush.color).toBe(0x336699)
  })

  it('keeps no tool, colour, view or selection for a picture that is not open', async () => {
    const asks: [string, Record<string, unknown>][] = [
      ['image.setTool', { tool: 'brush' }],
      ['image.setColors', { foreground: '#ff0000' }],
      ['image.swapColors', {}],
      ['image.resetColors', {}],
      ['image.setView', { rulers: false }],
      ['image.zoom', { zoom: 'in' }],
      ['image.deselect', {}],
      ['image.undo', {}],
      ['image.redo', {}],
    ]
    for (const [name, input] of asks)
      for (const path of [WALL, 'Textures/Gone.png']) {
        const result = await runAction(name, { path, ...input })
        expect(result).toMatchObject({ ok: false, error: expect.stringMatching(/is not open/) })
      }

    expect(Object.keys(useCanvasViews.getState().sessions)).toEqual([])
  })

  it('refuses a film, which it does not paint', async () => {
    const result = await runAction('image.get', { path: 'Videos/Intro.mp4' })

    expect(result.ok).toBe(false)
  })
})
