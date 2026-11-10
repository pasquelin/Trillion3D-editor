import { useTranslation } from 'react-i18next'
import { PICTURES } from '@shared/domain/asset'
import { QuietNote } from '@/components/QuietNote'
import { AssetField } from '@/components/AssetField/AssetField'
import { HINT_LEFT } from '@/helpers/tooltip'
import type { AssetListing } from '@/hooks/useProjectAssets'
import { useProjectPaths } from '@/hooks/useProjectPaths'
import { GROUND_MATERIAL_CHANNELS } from '@/model/world'
import { BrushKind } from './brushMask'
import { BRUSH_KIND_SLIDERS, setToolSettings } from './sculptFields'
import { SculptSelect, SculptSliders, SculptToggle } from './SculptRows'
import { useSculptSettings } from './sculptSettings'

/** A brush reads a PNG alone. */
const PNGS: AssetListing = { key: 'png', keep: path => /\.png$/i.test(path) }

/**
 * The brush types in the « Pinceau » section (its Type menu): circle, alpha, pattern and
 * component, with what each one takes — the image and its channel, its rotation, the
 * pattern's scale and offset, the component brush's size.
 */
export function WorldToolsBrushKind() {
  const kind = useSculptSettings(state => state.brushKind)
  const autoRotate = useSculptSettings(state => state.brushAutoRotate)
  const imaged = kind === 'alpha' || kind === 'pattern'
  return (
    <>
      <SculptSelect
        setting="brushKind"
        options={BrushKind.options}
        wordOf={value => `world.brushKind_${value}`}
      />
      {imaged ? <BrushImageField /> : null}
      {imaged ? (
        <SculptSelect
          setting="brushChannel"
          options={GROUND_MATERIAL_CHANNELS}
          wordOf={value => `world.groundChannel_${value}`}
        />
      ) : null}
      {kind === 'alpha' ? <SculptToggle setting="brushAutoRotate" /> : null}
      {kind === 'pattern' || (kind === 'alpha' && !autoRotate) ? (
        <SculptSliders sliders={BRUSH_KIND_SLIDERS.rotation} />
      ) : null}
      {kind === 'pattern' ? <SculptSliders sliders={BRUSH_KIND_SLIDERS.pattern} /> : null}
      {kind === 'component' ? <SculptSliders sliders={BRUSH_KIND_SLIDERS.component} /> : null}
    </>
  )
}

/** The project's PNG pictures, any of which an alpha or pattern brush can take. */
function BrushImageField() {
  const { t } = useTranslation()
  const image = useSculptSettings(state => state.brushImage)
  const paths = useProjectPaths(PNGS.keep, PNGS.key)
  if (paths.length === 0) return <QuietNote>{t('world.brushImageNone')}</QuietNote>
  return (
    <AssetField
      label={t('world.brushImage')}
      hint={HINT_LEFT(t('world.brushImageHint'))}
      value={image}
      accepts={PICTURES}
      only={PNGS}
      clearable={false}
      emptyLabel={t('world.brushImagePick')}
      onChange={brushImage => brushImage !== null && setToolSettings({ brushImage })}
      scId="world.brushImage"
    />
  )
}
