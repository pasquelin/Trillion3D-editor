import type { AssetKind } from '@/model/project'
import { KIND_ICON, KIND_INK } from '@/features/content/kindStyle'

/**
 * `roleInk` and `roleIcon` of AI Desktop Studio's `helpers/workspaces.ts`, on the editor's roles:
 * a folder serving a kind wears that kind's glyph and hue, the way the Content Browser draws the
 * very same folders — one colour code in the project, not one per surface.
 */

/** What a folder serving a section is inked in. */
export function roleInk(role: AssetKind): string {
  return KIND_INK[role]
}

/** What stands for a folder serving a section. Read off the kind table, never relisted. */
export function roleIcon(role: AssetKind): string {
  return KIND_ICON[role]
}
