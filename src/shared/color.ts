import { linearRgbOf } from './domain/color'

const fourDecimals = (value: number) => Math.round(value * 1e4) / 1e4

/**
 * A picked `#rrggbb` as the engine's linear colour vector (a sky tint, a light colour, an
 * albedo), rounded to four decimals for the files that keep it: `0.2159`, not
 * `0.21586050011389923`. The way back is `colourFromLinearRgb`.
 */
export function hexToLinear(hex: string): [number, number, number] {
  const [red, green, blue] = linearRgbOf(hex)
  return [fourDecimals(red), fourDecimals(green), fourDecimals(blue)]
}
