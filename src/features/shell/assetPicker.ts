import type { AssetType } from '@shared/domain/asset'
import type { MaterialType } from '@/features/material/useMaterialTypes'
import { createMountedHost } from '@/helpers/hostRegistry'

/** What a slot is asking to be filled with, put to whoever is showing the picker. */
export type AssetPickRequest = {
  /** The kinds the slot can take. Nothing else is offered. */
  accepts: readonly AssetType[]
  /** The name of the slot, for the window's own title. Already translated. */
  label: string
  /**
   * Of the `.mtlx` files, the types the slot takes — a call takes a function, a parent never
   * does: one kind, three things a file can hold, told apart by reading it. Every type unsaid.
   */
  materialTypes?: readonly MaterialType[]
  /** A file not offered: a material is never its own parent, nor a function what it calls. */
  without?: string
}

/** Answers with the asset chosen, or `null` when the choice was called off. */
export type AssetPicker = (request: AssetPickRequest) => Promise<string | null>

const host = createMountedHost<AssetPicker>()

/**
 * Declares the window as the place an asset is chosen from the WHOLE project — AI Desktop
 * Studio's `assetPicker.ts`. Returns the way to take it back down. The slot's own select is the
 * fast answer, a list of names; this one shows the same pictures AS pictures, and takes a search.
 * A window with no picker answers nothing, and the press does nothing.
 */
export const registerAssetPicker = host.hold

/** Whoever can ask, or `null` in a window that shows no picker. */
export const mountedAssetPicker = host.get
