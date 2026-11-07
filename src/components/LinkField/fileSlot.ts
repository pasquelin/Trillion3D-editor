import type { TFunction } from 'i18next'
import type { AssetType } from '@shared/domain/asset'
import type { DropAim } from '@/components/AssetDropTarget'
import { act } from '@/core/actions/registry'
import { mountedAssetPicker } from '@/features/shell/assetPicker'
import { landAimed } from '@/stores/level'
import { basename } from '@/vfs/types'
import type { LinkFieldProps } from './LinkField'

/** The words a slot of project files is told by, as translation keys. */
export type FileSlotWords = {
  none: string
  missing: string
  clear: string
  clearHint: string
  /** The press on the thumbnail. A 3D model is not picked by its picture: the browse button serves. */
  press?: { label: string; hint: string }
  browse: string
  browseHint: string
  open: string
  openHint: string
  /** The action the open press runs on the file held. */
  action: string
}

export const PICTURE_WORDS: FileSlotWords = {
  none: 'inspector.noTexture',
  missing: 'inspector.missingTexture',
  clear: 'inspector.clearTexture',
  clearHint: 'inspector.clearTextureHint',
  press: { label: 'inspector.pickPicture', hint: 'inspector.pickPictureHint' },
  browse: 'inspector.browseTexture',
  browseHint: 'inspector.browseTextureHint',
  open: 'inspector.openTexture',
  openHint: 'inspector.openTextureHint',
  action: 'files.open',
}

type FileSlot = Pick<
  LinkFieldProps,
  | 'accepts'
  | 'files'
  | 'emptyLabel'
  | 'missingLabel'
  | 'clearLabel'
  | 'clearHint'
  | 'press'
  | 'browse'
  | 'open'
>

/**
 * What a slot of project files says and does, the Details panel's, the Generator's and a sky's
 * alike: its words, the picker window under its press and its browse button, and the press that
 * opens what it holds. The window is asked for at press time, never at render: the shell mounts it,
 * and a slot that captured it while drawing would hold whatever was mounted when the panel first
 * opened. Its answer comes late, so it lands as a drop does: where the press was aimed (`aimAt`,
 * the slot's `DropAimContext`), as its own undo step (`landAimed`).
 */
export function fileSlot(
  t: TFunction,
  words: FileSlotWords,
  slot: {
    label: string
    value: string | null
    accepts: readonly AssetType[]
    onChange: (path: string) => void
    aimAt: DropAim
  },
): FileSlot {
  const { label, value, accepts, onChange, aimAt } = slot
  const browse = {
    label: t(words.browse),
    hint: t(words.browseHint),
    run: () => {
      const aimed = aimAt()
      void mountedAssetPicker()?.({ accepts, label }).then(chosen => {
        // `null` is the window being called off, not a choice of nothing — the empty entry of
        // the list is for that.
        if (chosen !== null) landAimed(aimed, basename(chosen), () => onChange(chosen))
      })
    },
  }
  return {
    accepts,
    files: true,
    emptyLabel: t(words.none),
    missingLabel: t(words.missing),
    clearLabel: t(words.clear),
    clearHint: t(words.clearHint),
    // The picker, under the gesture a hand reaches for first — and under the browse button too.
    press: words.press && { ...browse, label: t(words.press.label), hint: t(words.press.hint) },
    browse,
    open:
      value === null
        ? undefined
        : {
            label: t(words.open),
            hint: t(words.openHint),
            run: () => act(words.action, { path: value }, 'ui'),
          },
  }
}
