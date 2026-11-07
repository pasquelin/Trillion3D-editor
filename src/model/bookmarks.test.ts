import { describe, expect, it } from 'vitest'
import { bookmarkOf, withBookmark, withoutBookmarks } from './bookmarks'
import { emptyLevel } from './factory'
import { parseLevel, type CameraBookmark } from './level'

const here = (slot: number, x = 0): CameraBookmark => ({
  slot,
  position: [x, 2, 5],
  target: [0, 0, 0],
})

describe('camera bookmarks', () => {
  it('replaces what a slot held, and keeps the slots in order', () => {
    const level = withBookmark(
      withBookmark(withBookmark(emptyLevel('M'), here(3)), here(1)),
      here(3, 9),
    )

    expect(level.bookmarks?.map(one => one.slot)).toEqual([1, 3])
    expect(bookmarkOf(level, 3)?.position[0]).toBe(9)
  })

  it('drops the field with the last bookmark, so a scene saves as it did before', () => {
    const level = withBookmark(emptyLevel('M'), here(2))

    expect(withoutBookmarks(level, [2])).not.toHaveProperty('bookmarks')
    expect(withoutBookmarks(withBookmark(level, here(4)), [2]).bookmarks).toHaveLength(1)
  })

  it('opens a scene saved before bookmarks, and one saved with them', () => {
    expect(parseLevel(emptyLevel('Old')).ok).toBe(true)
    expect(parseLevel(withBookmark(emptyLevel('New'), here(0))).ok).toBe(true)
    expect(parseLevel({ ...emptyLevel('Bad'), bookmarks: [here(12)] }).ok).toBe(false)
  })
})
