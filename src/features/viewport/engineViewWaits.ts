/** What a setting holds now: the project's, the level's over it, else the schema's default. */
export type SettingReading = (name: string) => unknown

/**
 * The key of what an engine view waits on, null when it can draw. Only what the engine's code cuts:
 * - `lighting/manyLightsSampled/debug/modes.ts`: no sampled lighting, no view of it (0 for none);
 * - `hair/debugView.ts`, `hairDebugShown`: no strands, no hair view;
 * - `heterogeneousVolumes/voxelGridFrame.ts`: only the shadow phase builds the grids these read,
 *   and only while the shadows go through them.
 *
 * The shadow map views keep running with classic shadows (`vsmProject.ts`) and the probe, surface
 * cache and atlas views only say what they need in `views.ts`: none is claimed here.
 */
export function engineViewWait(mode: string, setting: SettingReading): string | null {
  if (mode.startsWith('sampled-lights-'))
    return setting('sampledLights') ? null : 'engineViews.needs.sampledLights'
  if (mode.startsWith('hair-'))
    return setting('hairStrands') ? null : 'engineViews.needs.hairStrands'
  if (mode.startsWith('heterogeneous-volumes-'))
    return setting('heterogeneousVolumesShadowsPipeline') === 1
      ? null
      : 'engineViews.needs.volumeGrids'
  return null
}
