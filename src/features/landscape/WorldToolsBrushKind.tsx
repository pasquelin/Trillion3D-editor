import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { QuietNote } from '@/components/QuietNote'
import { SelectField } from '@/components/SelectField'
import { fileChoice } from '@/features/content/FilePicture'
import { HINT_LEFT } from '@/helpers/tooltip'
import { useProjectPaths } from '@/hooks/useProjectPaths'
import { GROUND_MATERIAL_CHANNELS } from '@/model/world'
import { BrushKind } from './brushMask'
import { BRUSH_KIND_SLIDERS, setToolSettings } from './sculptFields'
import { SculptSelect, SculptSliders, SculptToggle } from './SculptRows'
import { useSculptSettings } from './sculptSettings'

const isPng = (path: string) => /\.png$/i.test(path)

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
  const paths = useProjectPaths(isPng, 'png')
  const options = useMemo(() => paths.map(path => fileChoice(path)), [paths])
  if (options.length === 0) return <QuietNote>{t('world.brushImageNone')}</QuietNote>
  return (
    <SelectField<string>
      label={t('world.brushImage')}
      hint={HINT_LEFT(t('world.brushImageHint'))}
      value={image}
      options={options}
      onChange={brushImage => setToolSettings({ brushImage })}
      unnamedLabel={t('world.brushImagePick')}
      scId="world.brushImage"
    />
  )
}
