import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { DragEvent } from 'react'
import { startLibraryDrag } from '@/helpers/assetDrag'
import { dropInto, folderAccepts } from './dropInto'
import { fromElsewhere } from './dropTone'

const { act } = vi.hoisted(() => ({ act: vi.fn() }))

vi.mock('@/core/actions/registry', async importOriginal => ({
  ...(await importOriginal<typeof import('@/core/actions/registry')>()),
  act,
}))

/** A drag of a library tile, as the platform hands it from `dragstart` to `drop`. */
function libraryDrag(): DragEvent<HTMLElement> {
  const data = new Map<string, string>()
  const dataTransfer = {
    setData: (type: string, value: string) => void data.set(type, value),
    getData: (type: string) => data.get(type) ?? '',
    get types() {
      return [...data.keys()]
    },
    effectAllowed: 'all',
  }
  // `as`: the readers ask `dataTransfer` alone of the event.
  const event = { dataTransfer } as unknown as DragEvent<HTMLElement>
  startLibraryDrag(event, { id: 'asset_1', type: 'image' })
  return event
}

beforeEach(() => act.mockReset())

describe('a library tile dropped on a folder of the browser', () => {
  it('is taken by any folder, as a file of the disk is', () => {
    const event = libraryDrag()
    expect(fromElsewhere(event, null)).toBe(true)
    expect(folderAccepts('Props')).toBe(true)
  })

  it('comes down straight into that folder, through cloud.pull', () => {
    dropInto(libraryDrag(), 'Props/Crates')

    expect(act).toHaveBeenCalledWith('cloud.pull', {
      remoteAssetIds: ['asset_1'],
      folder: 'Props/Crates',
    })
  })

  it('never lands in the trash', () => {
    dropInto(libraryDrag(), '.trash/2026-11-06')

    expect(act).not.toHaveBeenCalled()
  })
})
