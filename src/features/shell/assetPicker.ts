import type { AssetType } from '@shared/domain/asset'
import { createMountedHost } from '@/helpers/hostRegistry'

/** What a field is asking to be filled with, put to whoever is showing the picker. */
export type AssetPickRequest = {
  /** The kinds the field can take. Nothing else is offered. */
  accepts: readonly AssetType[]
  /** The name of the field, for the window's own title. Already translated. */
  label: string
  /**
   * The files offered, where the field lists them itself — of a material type (`useMaterialFiles`),
   * a sky's pictures, its own left out. Absent, every file of the kinds taken.
   */
  paths?: readonly string[]
  /** What the field holds: the window opens on it, picked. */
  value?: string | null
}

/** Answers with the asset chosen, or `null` when the choice was called off. */
export type AssetPicker = (request: AssetPickRequest) => Promise<string | null>

const host = createMountedHost<AssetPicker>()

/**
 * Declares the window as the place an asset is chosen from the WHOLE project — AI Desktop
 * Studio's `assetPicker.ts`. Returns the way to take it back down. The field's own list is the
 * fast answer, a list of names; this one shows the same files as tiles or as a list, by folder and
 * by kind. A window with no picker answers nothing, and the press does nothing.
 */
export const registerAssetPicker = host.hold

/** Whoever can ask, or `null` in a window that shows no picker. */
export const mountedAssetPicker = host.get
