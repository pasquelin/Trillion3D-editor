import { useTranslation } from 'react-i18next'
import { colourOf } from '@shared/domain/color'
import { PropertySection } from '@/components/PropertySection'
import { act } from '@/core/actions/registry'
import { DEFAULT_SHAPE_SIDES, type ShapeLayer } from '@/engines/canvas/canvasState'
import {
  DEFAULT_STROKE_WIDTH,
  isOpenShape,
  MAX_SIDES,
  MIN_SIDES,
  SHAPE_INK,
  takesSides,
} from '@/engines/canvas/shapeGeometry'
import { ColorRow, NumberRow, ToggleRow } from '@/features/details/fields'
import { MAX_PICTURE_SIDE } from '../imageFiles'
import { IntensityRow } from './IntensityRow'

/**
 * The paint of a shape layer, editable long after the drag that drew it — which is the whole point
 * of keeping the shape rather than its pixels. Through `image.setShape`.
 *
 * A shape keeps a fill or a stroke, never neither: a layer nobody can see is a row with no way
 * back. Where one is the only paint left, its switch is greyed and says to tick the other first —
 * rather than the other appearing on its own, which is a change nobody asked for. On a float
 * picture (`light`), how far past white its paint shines too.
 */
export function LayerShapeSection({
  path,
  layer,
  light,
}: {
  path: string
  layer: ShapeLayer
  light: boolean
}) {
  const { t } = useTranslation()
  const set = (paint: Record<string, unknown>) =>
    act('image.setShape', { path, layerId: layer.id, ...paint }, 'ui')
  // Narrowed once, so the callbacks below keep it non-null.
  const stroke = layer.stroke
  // A line or an arrow has no inside: its stroke is the whole of what it draws.
  const closed = !isOpenShape(layer.shape)
  const ink = colourOf(SHAPE_INK)

  return (
    <PropertySection title={t('imageDetails.shape')} scId="image.shape">
      {closed && (
        <ToggleRow
          label={t('imageDetails.shapeFilled')}
          hint={t('imageDetails.shapeFilledHint')}
          blocked={layer.fill !== null && !stroke ? t('imageDetails.shapeKeepsFill') : undefined}
          value={layer.fill !== null}
          scId="image.shapeFilled"
          onChange={filled => set({ fill: filled ? ink : null })}
        />
      )}
      {closed && layer.fill !== null && (
        <ColorRow
          label={t('imageDetails.shapeFill')}
          hint={t('imageDetails.shapeFillHint')}
          value={colourOf(layer.fill)}
          scId="image.shapeFill"
          onChange={fill => set({ fill })}
        />
      )}
      {closed && (
        <ToggleRow
          label={t('imageDetails.shapeStroked')}
          hint={t('imageDetails.shapeStrokedHint')}
          blocked={stroke && layer.fill === null ? t('imageDetails.shapeKeepsStroke') : undefined}
          value={stroke !== null}
          scId="image.shapeStroked"
          onChange={stroked =>
            set({ stroke: stroked ? { color: ink, width: DEFAULT_STROKE_WIDTH } : null })
          }
        />
      )}
      {stroke && (
        <>
          <ColorRow
            label={t('imageDetails.shapeStroke')}
            hint={t('imageDetails.shapeStrokeHint')}
            value={colourOf(stroke.color)}
            scId="image.shapeStroke"
            onChange={color => set({ stroke: { color, width: stroke.width } })}
          />
          <NumberRow
            label={t('imageDetails.shapeStrokeWidth')}
            hint={t('imageDetails.shapeStrokeWidthHint')}
            value={stroke.width}
            fallback={DEFAULT_STROKE_WIDTH}
            min={1}
            max={MAX_PICTURE_SIDE}
            step={1}
            scId="image.shapeStrokeWidth"
            onChange={width => set({ stroke: { color: colourOf(stroke.color), width } })}
          />
        </>
      )}
      {takesSides(layer.shape) && (
        // Named as the options bar names it; its reset gives a fresh tab's count.
        <NumberRow
          label={t('imageTools.sides')}
          hint={t('imageDetails.shapeSidesHint')}
          value={layer.sides}
          fallback={DEFAULT_SHAPE_SIDES}
          min={MIN_SIDES}
          max={MAX_SIDES}
          step={1}
          scId="image.shapeSides"
          onChange={sides => set({ sides })}
        />
      )}
      {light && (
        <IntensityRow
          value={layer.intensity}
          scId="image.shapeIntensity"
          onChange={intensity => set({ intensity })}
        />
      )}
    </PropertySection>
  )
}
