import {
  cloudPreviewUrl,
  FILE_KIND_OF_TYPE,
  type CloudAsset,
  type CloudAssetType,
} from '@shared/domain/cloudAsset'
import { KIND_ICON } from '@/features/content/kindStyle'

/** The glyph the browser gives that file, a sky keeping the skies' own. */
export const cloudTypeIcon = (type: CloudAssetType): string =>
  KIND_ICON[type === 'skybox' ? 'skybox' : FILE_KIND_OF_TYPE[type]]

/**
 * How many pixels to ask the CDN for, from the width the tile occupies. Two measurements by ADS:
 * `width=` is honoured exactly, and asking for more than the asset holds upsamples rather than
 * refuses, so its own width is the ceiling. The density is rounded up so a tile asks for one of
 * two or three widths ever: the CDN builds each new one on first demand.
 */
function askedWidth(cssWidth: number, assetWidth: number | undefined): number {
  const density = Math.max(1, Math.ceil(globalThis.devicePixelRatio || 1))
  const wanted = cssWidth * density
  return assetWidth === undefined ? wanted : Math.min(wanted, assetWidth)
}

/** What an asset of the account shows on a tile — ADS's `cloudTileFace`. */
export function cloudTileFace(
  asset: CloudAsset,
  cssWidth: number,
): { url: string | undefined; caption: string; fallbackIcon: string } {
  return {
    url: cloudPreviewUrl(asset, askedWidth(cssWidth, asset.width)) ?? undefined,
    caption: asset.name,
    fallbackIcon: cloudTypeIcon(asset.type),
  }
}
