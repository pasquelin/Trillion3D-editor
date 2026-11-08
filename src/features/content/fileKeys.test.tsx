// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { fireEvent, render } from '@/testing/library-fixtures'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { IS_MAC } from '@/helpers/platform'
import { duplicateEntries } from './contentCommands'
import { selectEntries } from './contentStore'
import { onFileKey } from './fileKeys'
import type { ListedEntry } from './fileOps'

vi.mock('./contentCommands', () => ({
  deleteEntries: vi.fn(),
  duplicateEntries: vi.fn(),
  openEntries: vi.fn(),
  viewContent: vi.fn(),
}))

const WALL: ListedEntry = {
  path: 'Textures/Wall.png',
  name: 'Wall.png',
  kind: 'file',
  size: 1,
  modified: 0,
  asset: 'texture',
}

/** A list of the Content Browser, answering its keys as `FileArea` does. */
const list = () => {
  const { container } = render(<div tabIndex={0} onKeyDown={event => onFileKey(event, [WALL])} />)
  const area = container.firstElementChild
  if (!area) throw new Error('no list')
  return area
}

/** ⌘D, or Ctrl+D away from a Mac; held, the browser repeats it. */
const duplicate = (on: Element, repeat = false) =>
  fireEvent.keyDown(on, { code: 'KeyD', key: 'd', metaKey: IS_MAC, ctrlKey: !IS_MAC, repeat })

beforeEach(() => {
  vi.clearAllMocks()
  selectEntries([WALL.path])
})

describe('the Content Browser’s keys', () => {
  // A held ⌘D repeats thirty times a second: one press is one copy.
  it('duplicates once for a held ⌘D, and keeps the repeats from the page', () => {
    const area = list()

    duplicate(area)
    const repeats = [duplicate(area, true), duplicate(area, true), duplicate(area, true)]

    expect(duplicateEntries).toHaveBeenCalledOnce()
    expect(duplicateEntries).toHaveBeenCalledWith([WALL.path])
    // `fireEvent` answers false once a listener prevented the browser's own.
    expect(repeats).toEqual([false, false, false])
  })
})
