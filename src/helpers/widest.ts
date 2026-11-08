/**
 * The longest of a control's readings — which one it is depends on the language — so its box can
 * hold that room and stop resizing under a dragged slider. By characters, which is exact where it
 * is used: every figure is drawn `tabular-nums`.
 */
export const widestOf = (readings: readonly string[]): string =>
  readings.reduce((held, one) => (one.length > held.length ? one : held), '')
