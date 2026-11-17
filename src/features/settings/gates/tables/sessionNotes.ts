/**
 * Two settings a session reads once, as it opens (`frame/prepare/setup.ts`): nothing they wait on,
 * so nothing to grey. Their line says when a change takes effect.
 */
export const SESSION_NOTES: Readonly<Record<string, string>> = {
  sortedTranslucentPixels: 'engineFields.gates.readAtOpen',
  fogSphereSupport: 'engineFields.gates.readAtOpen',
}
