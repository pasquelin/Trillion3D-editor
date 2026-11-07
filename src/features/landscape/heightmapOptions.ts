import { z } from 'zod'

/**
 * The choices of a heightmap import or export, apart from the files they read and write
 * (`heightmapTransfer.ts`): the actions take them at boot, the transfer loads at its first use.
 */

/**
 * How a resolution that is no whole number of components is made one: kept as it is (refused
 * when it does not fit), resampled to the nearest that fits, padded with its edge to the next one,
 * or cropped to the previous one.
 */
export const HeightmapFit = z.enum(['keep', 'resample', 'pad', 'crop'])
export type HeightmapFit = z.infer<typeof HeightmapFit>

export const HeightmapExportFormat = z.enum(['exr', 'png', 'raw'])
export type HeightmapExportFormat = z.infer<typeof HeightmapExportFormat>

/**
 * What is written: the relief as drawn (base and every enabled edit layer), the base alone, or
 * what one edit layer adds to it.
 */
export const HeightmapExportContent = z.enum(['combined', 'base', 'edit'])
export type HeightmapExportContent = z.infer<typeof HeightmapExportContent>

/** The usual 16-bit heightmap range: 65 536 steps of 1/128 cm × 100, ±256 m centred on 0. */
export const HEIGHTMAP_ELEVATION = { min: -256, max: 256 }
