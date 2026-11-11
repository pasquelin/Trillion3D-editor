import { mdiImageOutline } from '@mdi/js'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { EmptyState } from '@/components/EmptyState'
import { NumberField } from '@/components/NumberField'
import { PANEL_SCROLL } from '@/components/panelStyles'
import { PropertyRow } from '@/components/PropertyRow'
import { PropertySection } from '@/components/PropertySection'
import { SelectField } from '@/components/SelectField'
import { act } from '@/core/actions/registry'
import { adjustmentsOf, layerById } from '@/engines/canvas/canvasState'
import { TONE_MAPS, VIEW_EXPOSURE, type ToneMap } from '@/engines/canvas/viewport'
import type { PixelDepth } from '@shared/domain/floatPicture'
import { canvasViewOf, pickedLightOf, useCanvasViews } from '@/stores/canvasViews'
import { sameSize, type Size } from '@/engines/core/geometry'
import { cn } from '@/helpers/cn'
import { formatDecimal, joinReadings } from '@/helpers/format'
import { HINT_LEFT } from '@/helpers/tooltip'
import { NumberRow, ToggleRow } from '@/features/details/fields'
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
      {state.depth && <LightSection path={path} depth={state.depth} />}
      <PathsSection path={path} />
      <SlicesSection path={path} />
      <ArmedDetails path={path} state={state} />
    </div>
  )
}

/**
 * How a float picture's light is shown — its exposure in stops and its tone map, the screen's alone
 * (`image.setView`) — what each of its channels holds, and the light the eyedropper took last,
 * which its swatch, cut at white, cannot say.
 */
function LightSection({ path, depth }: { path: string; depth: PixelDepth }) {
  const { t, i18n } = useTranslation()
  // Each alone: the view object changes at every frame of a pan, which this shows nothing of.
  const exposure = useCanvasViews(state => canvasViewOf(state, path).exposure)
  const toneMap = useCanvasViews(state => canvasViewOf(state, path).toneMap)
  const light = useCanvasViews(state => pickedLightOf(state, path))
  const show = (view: { exposure?: number; toneMap?: ToneMap }): void =>
    void act('image.setView', { path, ...view }, 'ui')

  return (
    <PropertySection
      title={t('imageDetails.light')}
      description={t('imageDetails.lightDescription')}
      scId="image.light"
    >
      <PropertyRow label={t('imageDetails.depth')}>
        <span {...HINT_LEFT(t('imageDetails.depthHint'))}>{t(DEPTH_WORDS[depth])}</span>
      </PropertyRow>
      <NumberRow
        label={t('imageDetails.exposure')}
        hint={t('imageDetails.exposureHint')}
        value={exposure}
        min={VIEW_EXPOSURE.min}
        max={VIEW_EXPOSURE.max}
        step={VIEW_EXPOSURE.step}
        fallback={0}
        scId="image.exposure"
        onChange={next => show({ exposure: next })}
      />
      <SelectField<ToneMap>
        label={t('imageDetails.toneMap')}
        hint={HINT_LEFT(t('imageDetails.toneMapHint'))}
        value={toneMap}
        options={TONE_MAPS.map(map => ({ value: map, label: t(TONE_MAP_WORDS[map]) }))}
        scId="image.toneMap"
        onChange={next => show({ toneMap: next })}
      />
      {light && (
        <PropertyRow label={t('imageDetails.pickedLight')}>
          <span className="tabular-nums" {...HINT_LEFT(t('imageDetails.pickedLightHint'))}>
            {joinReadings([
              t('imageDetails.pickedRed', { value: lightWords(light[0], i18n.language) }),
              t('imageDetails.pickedGreen', { value: lightWords(light[1], i18n.language) }),
              t('imageDetails.pickedBlue', { value: lightWords(light[2], i18n.language) }),
            ])}
          </span>
        </PropertyRow>
      )}
    </PropertySection>
  )
}

/** What each channel of a float picture holds, in words. */
const DEPTH_WORDS: Record<PixelDepth, string> = {
  half: 'imageDetails.depthHalf',
  float: 'imageDetails.depthFloat',
}

/** Each tone map, in words. */
const TONE_MAP_WORDS: Record<ToneMap, string> = {
  clip: 'imageDetails.toneMapClip',
  reinhard: 'imageDetails.toneMapReinhard',
  aces: 'imageDetails.toneMapAces',
}

/** A channel of light as it reads: three decimals, enough for a shadow, more for a sun. */
const lightWords = (value: number | undefined, language: string): string =>
  formatDecimal(value ?? 0, language, { digits: 3 })

/** The armed layer, or the style or adjustment of it picked in the Layers panel. */
function ArmedDetails({ path, state }: { path: string; state: PictureStack }) {
  const picked = usePickedPart(path, state)
  const layer = layerById(state, state.activeLayerId)
  if (!layer) return null
  const style = picked?.kind === 'style' ? layer.styles?.[picked.id] : undefined
  if (picked?.kind === 'style' && style)
    return (
      <LayerStyleDetails
        key={picked.id}
        path={path}
        state={state}
        layer={layer}
        kind={picked.id}
        style={style}
      />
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
