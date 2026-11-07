import { act } from '@/core/actions/registry'
import { mountedAssetPicker } from '@/features/shell/assetPicker'
import { SKY_SOURCE_KINDS } from '@/model/skybox'

/** The project's pictures and videos as pictures, for a sky: asked at press time, by the shell. */
export function pickSkySource(path: string, label: string): void {
  void mountedAssetPicker()?.({ accepts: SKY_SOURCE_KINDS, label }).then(chosen => {
    // `null` is the window being called off, not a choice of nothing.
    if (chosen !== null) act('skybox.setSource', { path, source: chosen }, 'ui')
  })
}
