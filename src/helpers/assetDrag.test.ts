import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  carriesAsset,
  startAssetDrag as startContentDrag,
  typedAssetMime,
  type DraggedAsset,
} from '@/features/content/assetDrag'
import {
  draggedAssetType,
  droppedAsset,
  droppedAssets,
  startAssetDrag,
  startLibraryDrag,
} from './assetDrag'

const { runAction } = vi.hoisted(() => ({ runAction: vi.fn() }))

vi.mock('@/core/actions/registry', () => ({ runAction }))

/** A drag's store, as the platform hands it to `dragstart` and then to `drop`. */
function transfer() {
  const data = new Map<string, string>()
  const dataTransfer = {
    setData: (type: string, value: string) => void data.set(type, value),
    getData: (type: string) => data.get(type) ?? '',
    get types() {
      return [...data.keys()]
    },
    effectAllowed: 'all',
  }
  // `as`: the readers ask `types`, `getData` and `setData` alone of the platform's object.
  return { dataTransfer: dataTransfer as unknown as DataTransfer }
}

beforeEach(() => runAction.mockReset())

describe('an asset of the library, dragged', () => {
  it('flies as an asset of its kind, which any target reads during the hover', () => {
    const event = transfer()
    startLibraryDrag(event, { id: 'asset_1', type: 'image' })

    expect(carriesAsset(event)).toBe(true)
    expect(draggedAssetType(event)).toBe('texture')
    expect(event.dataTransfer.effectAllowed).toBe('copy')
  })

  it('reads a kind through the lowercase a browser turns every type into', () => {
    const event = transfer()
    event.dataTransfer.setData(typedAssetMime('levelSequence').toLowerCase(), 'Intro')

    expect(draggedAssetType(event)).toBe('levelSequence')
  })

  it('flies a mesh as the model it lands as', () => {
    const event = transfer()
    startLibraryDrag(event, { id: 'asset_1', type: 'mesh' })

    expect(draggedAssetType(event)).toBe('model')
  })

  it('comes down at the drop, through cloud.pull, and lands as its file', async () => {
    runAction.mockResolvedValue({
      ok: true,
      data: { outcomes: [{ assetId: 'asset_1', ok: true, path: 'Materials/stone.png' }] },
    })
    const event = transfer()
    startLibraryDrag(event, { id: 'asset_1', type: 'image' })

    expect(await droppedAsset(event)).toEqual({
      id: 'Materials/stone.png',
      type: 'texture',
      name: 'stone.png',
    })
    expect(runAction).toHaveBeenCalledWith('cloud.pull', { remoteAssetIds: ['asset_1'] }, 'ui')
  })

  it('uses the file the project already holds, which the pull answers', async () => {
    runAction.mockResolvedValue({
      ok: true,
      data: { outcomes: [{ assetId: 'a', ok: true, path: 'Images/mine.png', alreadyHere: true }] },
    })
    const event = transfer()
    startLibraryDrag(event, { id: 'a', type: 'image' })

    expect((await droppedAsset(event))?.id).toBe('Images/mine.png')
  })

  it('hands nothing to the target when it could not come down: the pull said why', async () => {
    runAction.mockResolvedValue({
      ok: true,
      data: { outcomes: [{ assetId: 'a', ok: false, error: 'network' }] },
    })
    const event = transfer()
    startLibraryDrag(event, { id: 'a', type: 'image' })

    expect(await droppedAsset(event)).toBeNull()
  })

  it('hands nothing when the pull itself was refused', async () => {
    runAction.mockResolvedValue({ ok: false, error: 'No project is open' })
    const event = transfer()
    startLibraryDrag(event, { id: 'a', type: 'mesh' })

    expect(await droppedAsset(event)).toBeNull()
  })
})

describe('a file of the project, dragged', () => {
  it('lands as itself, with nothing to fetch', async () => {
    const event = transfer()
    startAssetDrag(event, { id: 'Images/a.png', type: 'texture' })

    expect(await droppedAsset(event)).toMatchObject({ id: 'Images/a.png', type: 'texture' })
    expect(runAction).not.toHaveBeenCalled()
  })
})

describe('a drop a target takes whole', () => {
  it("brings every asset of the browser's drag, a folder left out", async () => {
    const event = transfer()
    const lead: DraggedAsset = { path: 'Images/a.png', kind: 'texture' }
    startContentDrag(event, lead, [
      lead,
      { path: 'Props', kind: 'folder' },
      { path: 'Audio/b.mp3', kind: 'audio' },
    ])

    expect((await droppedAssets(event)).map(asset => asset.id)).toEqual([
      'Images/a.png',
      'Audio/b.mp3',
    ])
    expect(runAction).not.toHaveBeenCalled()
  })

  it('brings an asset of the library down first, and nothing when it could not come', async () => {
    runAction.mockResolvedValue({
      ok: true,
      data: { outcomes: [{ assetId: 'a', ok: true, path: 'Images/mine.png' }] },
    })
    const event = transfer()
    startLibraryDrag(event, { id: 'a', type: 'image' })

    expect((await droppedAssets(event)).map(asset => asset.id)).toEqual(['Images/mine.png'])

    runAction.mockResolvedValue({ ok: false, error: 'No project is open' })
    expect(await droppedAssets(event)).toEqual([])
  })
})
