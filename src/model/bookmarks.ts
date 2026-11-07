import type { CameraBookmark, Level } from './level'

/** The bookmark in `slot`, if one was placed. */
export function bookmarkOf(level: Level, slot: number): CameraBookmark | undefined {
  return level.bookmarks?.find(bookmark => bookmark.slot === slot)
}

/** The level with `bookmark` in its slot, over what was there, the list kept in slot order. */
export function withBookmark(level: Level, bookmark: CameraBookmark): Level {
  const kept = (level.bookmarks ?? []).filter(one => one.slot !== bookmark.slot)
  return { ...level, bookmarks: [...kept, bookmark].sort((one, other) => one.slot - other.slot) }
}

/** The level without the bookmarks of `slots`, or without any. The field goes with the last one. */
export function withoutBookmarks(level: Level, slots?: readonly number[]): Level {
  const kept = slots ? (level.bookmarks ?? []).filter(one => !slots.includes(one.slot)) : []
  const next: Level = { ...level, bookmarks: kept }
  if (kept.length === 0) delete next.bookmarks
  return next
}
