import { useTranslation } from 'react-i18next'
import { INTENSITY_RANGE, type Intensity } from '@/engines/canvas/canvasState'
import { NumberRow } from '@/features/details/fields'

/**
 * How far past white a caption's or a shape's light goes, in stops, as a pro editor's HDR colour
 * picker sets it (`Intensity`). Drawn only on a float picture: a picture of bytes holds no light
 * past white, and refuses one.
 */
export function IntensityRow({
  value,
  scId,
  onChange,
}: {
  value: Intensity | undefined
  scId: string
  onChange: (intensity: Intensity) => void
}) {
  const { t } = useTranslation()
  return (
    <NumberRow
      label={t('imageDetails.intensity')}
      hint={t('imageDetails.intensityHint')}
      value={value ?? 0}
      fallback={0}
      min={INTENSITY_RANGE.min}
      max={INTENSITY_RANGE.max}
      step={0.1}
      scId={scId}
      onChange={onChange}
    />
  )
}
