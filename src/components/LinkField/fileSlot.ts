import type { TFunction } from 'i18next'
import { isRecord } from '@shared/guards'
import type { AssetType } from '@shared/domain/asset'
import type { DropAim } from '@/components/AssetDropTarget'
import { act, runAction } from '@/core/actions/registry'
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
  /** A new file made for the slot by `action` (`{ name, template }`), which answers its `path`. */
  create?: { label: string; hint: string; action: string }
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
  create: {
    label: 'inspector.newPicture',
    hint: 'inspector.newPictureHint',
    action: 'image.create',
  },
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
  | 'create'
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
    /** What a new file made for the slot starts from: a picture's format (`image.create`). */
    template?: string
  },
): FileSlot {
  const { label, value, accepts, onChange, aimAt, template } = slot
  const made = words.create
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
    create: made && {
      label: t(made.label),
      hint: t(made.hint),
      // Named after the slot, made and opened by the action an agent runs, then put in the slot
      // as a drop lands: where the press was aimed, one undo step.
      run: () => void landMade(aimAt, made.action, { name: label, template }, onChange),
    },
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

/** The `path` an action answered, when it made a file. */
const madePath = (data: unknown): string | null =>
  isRecord(data) && typeof data.path === 'string' ? data.path : null

/**
 * A file made by an action for a field, put in it as a drop lands: where the press was aimed
 * (`aimAt`, the field's `DropAimContext`), as its own undo step (`landAimed`), the answer coming
 * late. `pathOf` reads the made file's path from the action's answer.
 */
export async function landMade(
  aimAt: DropAim,
  action: string,
  input: Record<string, unknown>,
  onChange: (path: string) => void,
  pathOf: (data: unknown) => string | null = madePath,
): Promise<void> {
  const aimed = aimAt()
  const result = await runAction(action, input, 'ui')
  const path = result.ok ? pathOf(result.data) : null
  if (path) landAimed(aimed, basename(path), () => onChange(path))
}
