import { useTranslation } from 'react-i18next'
import { INTENSITY_RANGE, type Intensity } from '@/engines/canvas/canvasState'
import { NumberRow } from '@/features/details/fields'
import { useCanvases } from '@/stores/canvases'
import { holdsLight } from '../layerRules'

/**
 * How far past white a caption's or a shape's light goes, in stops, as a pro editor's HDR colour
 * picker sets it (`Intensity`). Drawn only on a float picture, as the picture `path` held says
 * (`holdsLight`): a picture of bytes holds no light past white, and refuses one.
 */
export function IntensityRow({
  path,
  value,
  scId,
  onChange,
}: {
  path: string
  value: Intensity | undefined
  scId: string
  onChange: (intensity: Intensity) => void
}) {
  const { t } = useTranslation()
  const light = useCanvases(state => {
    const entry = state.entries[path]
    return entry !== undefined && holdsLight(entry.state)
  })
  if (!light) return null
  return (
    <NumberRow
      label={t('imageDetails.intensity')}
      hint={t('imageDetails.intensityHint')}
      value={value ?? 0}
      fallback={0}
      min={INTENSITY_RANGE.min}
      max={INTENSITY_RANGE.max}
      scId={scId}
      onChange={onChange}
    />
  )
}
