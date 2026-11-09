import { mdiImageOutline } from '@mdi/js'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { EmptyState } from '@/components/EmptyState'
import { NumberField } from '@/components/NumberField'
import { PANEL_SCROLL } from '@/components/panelStyles'
import { PropertySection } from '@/components/PropertySection'
import { act } from '@/core/actions/registry'
import { adjustmentsOf, layerById } from '@/engines/canvas/canvasState'
import { sameSize, type Size } from '@/engines/core/geometry'
import { cn } from '@/helpers/cn'
import { HINT_LEFT } from '@/helpers/tooltip'
import { ToggleRow } from '@/features/details/fields'
import { MAX_PICTURE_SIDE } from '../imageFiles'
import { sizeWanted } from '../pictureSize'
import { FilterSection } from './FilterSection'
import { usePickedPart, usePictureStack, type PictureStack } from './frontPicture'
import { LayerAdjustmentDetails } from './LayerAdjustmentDetails'
import { LayerDetails } from './LayerDetails'
import { LayerStyleDetails } from './LayerStyleDetails'
import { PathsSection } from './PathsSection'
import { SelectionSection } from './SelectionSection'
import { SlicesSection } from './SlicesSection'

/**
 * The Details face of a picture in front: the filter being set on it first, when one is, then how
 * the armed selection tool takes pixels, while one is, then the picture itself, its paths and its
 * slices, then the layer armed in its stack — AI Desktop Studio's `CanvasInspector` (its size) and
 * `LayerInspector` — or the style or adjustment of it picked in the Layers panel. Every control
 * calls the action an agent would.
 */
export function ImageDetails({ path }: { path: string }) {
  const { t } = useTranslation()
  const state = usePictureStack(path)
  if (!state) return <EmptyState icon={mdiImageOutline} message={t('image.loading')} />

  return (
    <div className={cn(PANEL_SCROLL, 'overflow-x-hidden')}>
      <FilterSection path={path} picture={state} />
      <SelectionSection path={path} />
      <PictureSection path={path} width={state.width} height={state.height} />
      <PathsSection path={path} />
      <SlicesSection path={path} />
      <ArmedDetails path={path} state={state} />
    </div>
  )
}

/** The armed layer, or the style or adjustment of it picked in the Layers panel. */
function ArmedDetails({ path, state }: { path: string; state: PictureStack }) {
  const picked = usePickedPart(path, state)
  const layer = layerById(state, state.activeLayerId)
  if (!layer) return null
  const style = picked?.kind === 'style' ? layer.styles?.[picked.id] : undefined
  if (picked?.kind === 'style' && style)
    return (
      <LayerStyleDetails key={picked.id} path={path} layer={layer} kind={picked.id} style={style} />
    )
  const adjustment =
    picked?.kind === 'adjustment' && adjustmentsOf(layer).find(one => one.id === picked.id)
  return adjustment ? (
    <LayerAdjustmentDetails key={adjustment.id} path={path} layer={layer} adjustment={adjustment} />
  ) : (
    <LayerDetails path={path} state={state} layer={layer} />
  )
}

/**
 * The picture's size — its frame (`image.resizeCanvas`: the top-left corner kept, nothing scaled)
 * or, « Rééchantillonner » on, the picture itself (`image.resizeImage`: every pixel scaled, the
 * other side following in proportion). Held until the field is left: a size is cut on every value
 * a field emits, and typing `1024` would cut the picture to one pixel on its first digit. One
 * step, on the gesture's end.
 */
function PictureSection({ path, width, height }: { path: string } & Size) {
  const { t } = useTranslation()
  const [pending, setPending] = useState<Size | null>(null)
  const [resample, setResample] = useState(false)
  const size = pending ?? { width, height }
  const apply = (): void => {
    if (pending && !sameSize(pending, { width, height }))
      act(resample ? 'image.resizeImage' : 'image.resizeCanvas', { path, ...pending }, 'ui')
    setPending(null)
  }
  // Resampled, the other side follows, as the action has it: a picture scaled out of proportion
  // is rarely meant.
  const sided = (next: Partial<Size>): Size =>
    resample ? sizeWanted({ width, height }, next) : { ...size, ...next }

  return (
    <PropertySection title={t('imageDetails.picture')} scId="image.picture">
      <NumberField
        label={t('imageDetails.width')}
        hint={HINT_LEFT(t(resample ? 'imageDetails.widthResampleHint' : 'imageDetails.widthHint'))}
        value={size.width}
        min={1}
        max={MAX_PICTURE_SIDE}
        step={1}
        scId="image.width"
        onChange={next => setPending(sided({ width: next }))}
        onGestureEnd={apply}
      />
      <NumberField
        label={t('imageDetails.height')}
        hint={HINT_LEFT(
          t(resample ? 'imageDetails.heightResampleHint' : 'imageDetails.heightHint'),
        )}
        value={size.height}
        min={1}
        max={MAX_PICTURE_SIDE}
        step={1}
        scId="image.height"
        onChange={next => setPending(sided({ height: next }))}
        onGestureEnd={apply}
      />
      <ToggleRow
        label={t('imageDetails.resample')}
        hint={t('imageDetails.resampleHint')}
        value={resample}
        scId="image.resample"
        onChange={setResample}
      />
    </PropertySection>
  )
}
