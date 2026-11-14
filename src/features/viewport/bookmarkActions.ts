import { z } from 'zod'
import { defineAction, type ActionDef } from '@/core/actions/registry'
import { requireViewport } from '@/engine/viewportRegistry'
import { bookmarkOf, withBookmark, withoutBookmarks } from '@/model/bookmarks'
import { BOOKMARK_SLOTS } from '@/model/level'
import { editLevel, requireLevel } from '@/stores/level'
import { noViewportEdit } from './viewActions'

/**
 * Camera bookmarks: a place for the editor camera kept in the level (ten slots, the
 * digits), set and recalled by key. Placing and clearing them edit the level: one undo step each,
 * saved with it.
 */

const Slot = z
  .number()
  .int()
  .min(0)
  .max(BOOKMARK_SLOTS - 1)
  .describe('0 to 9, the digit the bookmark is kept under')

export const BOOKMARK_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'viewport.setBookmark',
    title: 'actions.viewport.setBookmark',
    description:
      'Keeps where the editor camera stands and what it looks at under a bookmark slot of the open scene (key: Ctrl+digit), over what the slot held. Saved with the scene; one undo step. viewport.jumpToBookmark goes back to it. Returns the bookmark.',
    input: z.object({ slot: Slot }),
    risk: 'edit',
    unavailable: noViewportEdit,
    run: async ({ slot }) => {
      const { position, target } = (await requireViewport()).cameraPose()
      const bookmark = { slot, position, target }
      editLevel(`bookmark:${slot}:${Date.now()}`, level => withBookmark(level, bookmark))
      return bookmark
    },
  }),
  defineAction({
    name: 'viewport.jumpToBookmark',
    title: 'actions.viewport.jumpToBookmark',
    description:
      "Puts the editor camera back where a bookmark slot of the open scene keeps it (key: the digit alone). Refused for an empty slot; the scene lists its bookmarks in level.get (bookmarks). Refused too while the tab in front is a Level Sequence's showing a stage of its own: the scene's places are not on it. Returns the bookmark.",
    input: z.object({ slot: Slot }),
    risk: 'read',
    unavailable: noViewportEdit,
    run: async ({ slot }) => {
      const bookmark = bookmarkOf(requireLevel(), slot)
      if (!bookmark) throw new Error(`No bookmark ${slot} in this scene: place one first`)
      ;(await requireViewport()).placeCamera(bookmark.position, bookmark.target)
      return bookmark
    },
  }),
  defineAction({
    name: 'viewport.clearBookmarks',
    title: 'actions.viewport.clearBookmarks',
    description:
      'Removes bookmarks from the open scene: the slots given, or every one (the menu’s « Clear all bookmarks »). One undo step. Returns the bookmarks left.',
    input: z.object({ slots: z.array(Slot).min(1).optional() }),
    risk: 'edit',
    unavailable: noViewportEdit,
    run: ({ slots }) => {
      const level = requireLevel()
      const gone = withoutBookmarks(level, slots)
      // Nothing to take away is no step in the history.
      if ((gone.bookmarks?.length ?? 0) === (level.bookmarks?.length ?? 0))
        return level.bookmarks ?? []
      return editLevel(`bookmarks:clear:${Date.now()}`, () => gone).bookmarks ?? []
    },
  }),
]
