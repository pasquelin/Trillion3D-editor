/**
 * Two settings a session reads once, as it opens (`frame/prepare/setup.ts`): nothing they wait on,
 * so nothing to grey. Their line says when a change takes effect.
 */
export const SESSION_NOTES: Readonly<Record<string, string>> = {
  oitSortedPixels: 'engineFields.gates.readAtOpen',
  localFogVolumeSupport: 'engineFields.gates.readAtOpen',
}
