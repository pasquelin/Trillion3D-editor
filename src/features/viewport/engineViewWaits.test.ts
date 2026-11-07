import { describe, expect, it } from 'vitest'
import { engineViewWait } from './engineViewWaits'

const reading = (values: Record<string, unknown>) => (name: string) => values[name]

describe('what an engine view waits on', () => {
  // `lighting/manyLightsSampled/debug/modes.ts`: `!settings.sampledLights ? 0` for both kinds.
  it('a sampled-light view waits on the sampled lights', () => {
    for (const mode of ['sampled-lights-overview', 'sampled-lights-complexity-opaque'])
      expect(engineViewWait(mode, reading({}))).toBe('engineViews.needs.sampledLights')
    expect(engineViewWait('sampled-lights-overview', reading({ sampledLights: true }))).toBeNull()
  })

  // `hair/debugView.ts`: `hairDebugShown` asks `hairStrands`.
  it('a hair view waits on the strands', () => {
    expect(engineViewWait('hair-light-bounds', reading({}))).toBe('engineViews.needs.hairStrands')
    expect(engineViewWait('hair-light-bounds', reading({ hairStrands: true }))).toBeNull()
  })

  // `voxelGridFrame.ts`: only the shadow phase builds the grids this view reads.
  it('a voxel grid view waits on the pipeline that builds the grids', () => {
    const view = 'heterogeneous-volumes-delta-tracking'
    const pipeline = 'heterogeneousVolumesShadowsPipeline'
    expect(engineViewWait(view, reading({ [pipeline]: 0 }))).toBe('engineViews.needs.volumeGrids')
    expect(engineViewWait(view, reading({ [pipeline]: 1 }))).toBeNull()
  })

  it('claims nothing it has not read in the engine', () => {
    for (const mode of [
      'beauty',
      'virtual-shadow-map-cached-page',
      'screen-probe-traces',
      'surface-cache-coverage',
      'rect-light-atlas',
    ])
      expect(engineViewWait(mode, reading({}))).toBeNull()
  })
})
