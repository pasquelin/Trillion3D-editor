import { mdiImagePlusOutline } from '@mdi/js'
import { isRecord } from '@shared/guards'
import type { DropAim } from '@/components/AssetDropTarget'
import { runAction } from '@/core/actions/registry'
import type { ImageTemplate } from '@/features/image/imageTemplates'
import { mountedAssetPicker, type AssetPickRequest } from '@/features/shell/assetPicker'
import { landAimed } from '@/stores/level'
import { basename } from '@/vfs/types'
import type { AssetPress } from './assetPress'

/**
 * The picker window, asked for at press time, never at render: the shell mounts it, and a field
 * that captured it while drawing would hold whatever was mounted when the panel first opened. Its
 * answer comes late, so it lands as a drop does: where the press was aimed (`aimAt`, the field's
 * `DropAimContext`), as its own undo step (`landAimed`). `null` is the window called off, not a
 * choice of nothing — « None » in the list is for that.
 */
export function browseFor(
  request: AssetPickRequest,
  aimAt: DropAim,
  onChange: (path: string) => void,
): void {
  const aimed = aimAt()
  void mountedAssetPicker()?.(request).then(chosen => {
    if (chosen !== null) landAimed(aimed, basename(chosen), () => onChange(chosen))
  })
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

/**
 * « New picture » at the foot of a field: a PNG made by `image.create` from `template`, named
 * `name` — the field's, so the file says what it is for —, opened, and put in the field as a drop
 * lands (`landMade`).
 */
export const newPicturePress = (
  words: { label: string; hint: string },
  aimAt: DropAim,
  made: { name: string; template?: ImageTemplate },
  onChange: (path: string) => void,
): AssetPress => ({
  ...words,
  icon: mdiImagePlusOutline,
  run: () => void landMade(aimAt, 'image.create', made, onChange),
})
