// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { fireEvent, render, screen, waitFor } from '@/testing/library-fixtures'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PICTURES, assetOfPath, type Asset, type AssetType } from '@shared/domain/asset'
import {
  beginEditGesture,
  currentEditGesture,
  endEditGesture,
  heldEditGesture,
} from '@/core/gesture'
import { ASSET_MIME, startAssetDrag as startContentDrag } from '@/features/content/assetDrag'
import { startAssetDrag } from '@/helpers/assetDrag'
import { dragTransfer } from '@/helpers/drag-fixtures'
import { i18n } from '@/i18n/i18n'
import { AssetDropTarget, DropAimContext } from './AssetDropTarget'

/**
 * Ported from AI Desktop Studio's `AssetDropTarget.test.tsx`, on the editor's assets: a project
 * file whose path is its id, of the editor's kinds (`texture` for ADS's `image`, `model` for
 * `mesh`). ADS's desktop import crosses its bridge; the editor's is `importFiles`, mocked here.
 * ADS's « an id the catalogue does not hold » becomes « a drag of a folder »: the editor has no
 * catalogue, and a folder is the one thing a drag of its own carries that is no asset.
 */
const imported = vi.hoisted(() => ({ importFiles: async (_files: readonly File[]) => [''] }))

vi.mock('@/features/content/importFiles', () => ({
  importFiles: (files: readonly File[]) => imported.importFiles(files),
}))

const writeLog = vi.hoisted(() => vi.fn())
vi.mock('@/stores/editor', async importOriginal => ({
  ...(await importOriginal<typeof import('@/stores/editor')>()),
  writeLog,
}))

const asset: Asset = { id: 'Images/moss.png', name: 'moss.png', type: 'texture' }

function dragging(type: AssetType): DataTransfer {
  const dataTransfer = dragTransfer()
  startAssetDrag({ dataTransfer }, { id: asset.id, type })
  return dataTransfer
}

function desktopFile(name: string): DataTransfer {
  return desktopFiles([name])
}

function desktopFiles(names: readonly string[]): DataTransfer {
  const dataTransfer = dragTransfer()
  dataTransfer.setData('Files', '')
  Object.defineProperty(dataTransfer, 'files', {
    value: names.map(name => new File(['asset'], name)),
  })
  return dataTransfer
}

/** What Chromium really hands a `dragover`: the store is protected, so no name is readable. */
function protectedDesktopDrag(): DataTransfer {
  const dataTransfer = dragTransfer()
  dataTransfer.setData('Files', '')
  // An EMPTY list, never a missing one: the store is protected, not absent.
  Object.defineProperty(dataTransfer, 'files', { value: [] })
  return dataTransfer
}

function target(accepts: readonly AssetType[], onDrop = vi.fn()) {
  render(
    <AssetDropTarget accepts={accepts} onDrop={onDrop}>
      <span>slot</span>
    </AssetDropTarget>,
  )
  // `as`: the span is always rendered inside the target's own `<div>`.
  return { surface: screen.getByText('slot').parentElement as Element, onDrop }
}

/** A target under an aim, which the test lets go of; `taken` counts the drops that took it. */
function aimedTarget(accepts: readonly AssetType[]) {
  const onDrop = vi.fn()
  const aim = { held: true, taken: 0 }
  const aimAt = () => {
    aim.taken += 1
    return () => aim.held
  }
  render(
    <DropAimContext value={aimAt}>
      <AssetDropTarget accepts={accepts} onDrop={onDrop}>
        <span>slot</span>
      </AssetDropTarget>
    </DropAimContext>,
  )
  // `as`: the span is always rendered inside the target's own `<div>`.
  return { surface: screen.getByText('slot').parentElement as Element, onDrop, aim }
}

describe('a surface an asset can be dropped onto', () => {
  beforeEach(() => {
    imported.importFiles = async () => []
    writeLog.mockReset()
  })

  // Awaited, because the drop resolves through `droppedAsset`, which every surface shares.
  it('hands over the asset, not the id the drag carried', async () => {
    const { surface, onDrop } = target(PICTURES)

    fireEvent.drop(surface, { dataTransfer: dragging('texture') })

    await waitFor(() => expect(onDrop).toHaveBeenCalledWith(asset))
  })

  it('hands nothing over once what it was aimed at is gone by the time the asset came, and says so', async () => {
    const { surface, onDrop, aim } = aimedTarget(PICTURES)

    fireEvent.drop(surface, { dataTransfer: dragging('texture') })
    aim.held = false

    // A task later, every microtask the drop resolves through has run.
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(onDrop).not.toHaveBeenCalled()
    expect(aim.taken).toBe(1)
    expect(writeLog).toHaveBeenCalledWith(
      'warning',
      'level',
      i18n.t('content.log.dropMissed', { name: asset.name }),
    )
  })

  it('takes nothing a desktop import brought in once what it was aimed at is gone', async () => {
    let imports: (paths: string[]) => void = () => undefined
    imported.importFiles = () => new Promise(resolve => (imports = resolve))
    const { surface, onDrop, aim } = aimedTarget(['model'])

    fireEvent.drop(surface, { dataTransfer: desktopFile('chair.obj') })
    aim.held = false
    imports(['Models/chair.obj'])

    await waitFor(() => expect(writeLog).toHaveBeenCalled())
    expect(onDrop).not.toHaveBeenCalled()
    expect(aim.taken).toBe(1)
  })

  it('lands as its own undo step, never in the gesture a hand holds meanwhile', async () => {
    const landedIn: (number | null)[] = []
    const { surface } = target(
      PICTURES,
      vi.fn(() => landedIn.push(currentEditGesture())),
    )
    beginEditGesture()
    const held = heldEditGesture()

    fireEvent.drop(surface, { dataTransfer: dragging('texture') })

    await waitFor(() => expect(landedIn).toHaveLength(1))
    endEditGesture()
    expect(landedIn[0]).not.toBeNull()
    expect(landedIn[0]).not.toBe(held)
  })

  it('says nothing when the drag carries a folder rather than an asset', async () => {
    const { surface, onDrop } = target(PICTURES)
    const dataTransfer = dragTransfer()
    const folder = { path: 'Images', kind: 'folder' } satisfies {
      path: string
      kind: 'folder'
    }
    startContentDrag({ dataTransfer }, folder, [folder])

    fireEvent.drop(surface, { dataTransfer })

    // Settled rather than asserted straight away: the answer arrives a microtask later, and a
    // synchronous `not.toHaveBeenCalled` would pass even if the drop did hand something over.
    await Promise.resolve()
    expect(onDrop).not.toHaveBeenCalled()
  })

  // Only a prevented dragover makes a drop land. Preventing one we would refuse promises
  // something the drop then quietly fails to do.
  it('lets a drop land only when it would accept it', () => {
    const { surface } = target(['texture'])

    const welcome = fireEvent.dragOver(surface, { dataTransfer: dragging('texture') })
    const refused = fireEvent.dragOver(surface, { dataTransfer: dragging('audio') })

    // `fireEvent` answers false when the handler called `preventDefault`.
    expect(welcome).toBe(false)
    expect(refused).toBe(true)
  })

  it('never claims a drag that is not ours, so a file from the desktop passes through', () => {
    const { surface } = target(PICTURES)

    expect(fireEvent.dragOver(surface, { dataTransfer: dragTransfer() })).toBe(true)
  })

  it('welcomes a compatible desktop file and refuses an incompatible format in red', () => {
    const { surface } = target(['model'])

    expect(fireEvent.dragOver(surface, { dataTransfer: desktopFile('chair.obj') })).toBe(false)
    expect(surface.className).toContain('outline-accent')

    expect(fireEvent.dragOver(surface, { dataTransfer: desktopFile('notes.txt') })).toBe(false)
    expect(surface.className).toContain('outline-danger')
  })

  it('keeps a protected desktop drag neutral until the operating system reveals its name', () => {
    const { surface } = target(['model'])
    const transfer = desktopFiles([])

    expect(fireEvent.dragOver(surface, { dataTransfer: transfer })).toBe(false)
    expect(surface.className).not.toContain('outline-accent')
    expect(surface.className).not.toContain('outline-danger')
  })

  it('accepts a drag that announces no kind rather than refusing it', () => {
    // A drop that silently does nothing is worse than one that lands somewhere sensible.
    const dataTransfer = dragTransfer()
    dataTransfer.setData(ASSET_MIME, 'asset_1')

    const { surface } = target(['audio'])

    expect(fireEvent.dragOver(surface, { dataTransfer })).toBe(false)
  })

  it('draws its answer while the asset is flying, and drops it again on leaving', () => {
    const { surface } = target(['texture'])

    fireEvent.dragOver(surface, { dataTransfer: dragging('texture') })
    expect(surface.className).toContain('outline-accent')

    fireEvent.dragOver(surface, { dataTransfer: dragging('audio') })
    expect(surface.className).toContain('outline-danger')

    fireEvent.dragLeave(surface, { relatedTarget: document.body })
    expect(surface.className).not.toContain('outline-')
  })

  // `dragleave` bubbles from every child: crossing from a canvas onto the toolbar above it fired
  // one, and the outline flickered off and back on several times a second during a drag.
  it('holds its outline when the pointer only crosses onto a child', () => {
    const { surface } = target(['texture'])
    fireEvent.dragOver(surface, { dataTransfer: dragging('texture') })

    fireEvent.dragLeave(surface, { relatedTarget: screen.getByText('slot') })

    expect(surface.className).toContain('outline-accent')
  })

  it('leaves the surface behind it alone when it is exclusive', () => {
    const outer = vi.fn()
    render(
      <div onDrop={outer}>
        <AssetDropTarget accepts={PICTURES} onDrop={vi.fn()} exclusive>
          <span>field</span>
        </AssetDropTarget>
      </div>,
    )

    // `as`: the span is always rendered inside the target's own `<div>`.
    fireEvent.drop(screen.getByText('field').parentElement as Element, {
      dataTransfer: dragging('texture'),
    })

    expect(outer).not.toHaveBeenCalled()
  })

  it('imports a compatible desktop file before handing it to the target', async () => {
    const importFiles = vi.fn(async (_files: readonly File[]) => ['Models/chair.obj'])
    imported.importFiles = importFiles
    const { surface, onDrop } = target(['model'])

    fireEvent.drop(surface, { dataTransfer: desktopFile('chair.obj') })

    await waitFor(() => expect(onDrop).toHaveBeenCalledWith(assetOfPath('Models/chair.obj')))
    expect(importFiles.mock.calls[0]?.[0].map(file => file.name)).toEqual(['chair.obj'])
  })

  it('lets a drag whose names it cannot read through, rather than forbidding the drop', () => {
    const { surface } = target(PICTURES)
    const dataTransfer = protectedDesktopDrag()

    fireEvent.dragOver(surface, { dataTransfer })

    // `none` stops the browser sending `drop` at all, and the store is protected on EVERY real
    // dragover — set on a neutral tone, nothing dropped from the desktop ever imported.
    expect(dataTransfer.dropEffect).toBe('copy')
  })

  it('hands the compatible part of a mixed desktop batch to the target', async () => {
    const importFiles = vi.fn(async (_files: readonly File[]) => ['Models/table.obj'])
    imported.importFiles = importFiles
    const { surface, onDrop } = target(['model'])
    const transfer = desktopFiles(['table.obj', 'notes.txt'])

    fireEvent.dragOver(surface, { dataTransfer: transfer })
    expect(surface.className).toContain('outline-danger')
    expect(transfer.dropEffect).toBe('copy')
    fireEvent.drop(surface, { dataTransfer: transfer })

    await waitFor(() => expect(onDrop).toHaveBeenCalledWith(assetOfPath('Models/table.obj')))
    expect(importFiles).toHaveBeenCalledOnce()
    expect(importFiles.mock.calls[0]?.[0].map(file => file.name)).toEqual(['table.obj'])
  })
})
