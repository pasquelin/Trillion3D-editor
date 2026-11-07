import { i18n } from '@/i18n/i18n'
import { bookmarkOf } from '@/model/bookmarks'
import { useLevelStore } from '@/stores/level'

/**
 * Why a bookmark row cannot run: its slot holds none (`null` asks about every slot, which is what
 * clearing them all needs). Greyed with its reason rather than dropped, so the ten rows keep their
 * places under the hand.
 */
export function bookmarkMissing(slot: number | null): string | null {
  const level = useLevelStore.getState().level
  if (!level) return i18n.t('viewport.bookmarkNone')
  const held = slot === null ? (level.bookmarks?.length ?? 0) > 0 : bookmarkOf(level, slot)
  return held ? null : i18n.t('viewport.bookmarkNone')
}
