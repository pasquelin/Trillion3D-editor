import { mdiImagePlusOutline } from '@mdi/js'
import { memo, useContext } from 'react'
import { useTranslation } from 'react-i18next'
import { DropAimContext } from '@/components/AssetDropTarget'
import { AssetField } from '@/components/AssetField/AssetField'
import { landMade } from '@/components/AssetField/assetLanding'
import { PropertySection } from '@/components/PropertySection'
import { act } from '@/core/actions/registry'
import { HINT_LEFT } from '@/helpers/tooltip'
import { SKY_SOURCE_KINDS } from '@/model/skybox'
import { useSkyFiles } from '../useSkyOptions'

/**
 * The panorama this sky is made of, as ADS's `SkyboxInspectorSource` draws it: the project's
 * pictures and its 360° videos on the editor's one asset field, a sky painted for it (« New
 * picture »), a drop.
 *
 * `memo` for ADS's reason: Details redraws on every frame a slider drag emits, and this subtree
 * lists every picture the project holds.
 */
export const SkyboxDetailsSource = memo(function SkyboxDetailsSource({
  path,
  source,
}: {
  path: string
  source: string | null
}) {
  const { t } = useTranslation()
  const files = useSkyFiles(source)
  const aimAt = useContext(DropAimContext)
  const label = t('skybox.panorama')

  const place = (chosen: string | null): void =>
    act('skybox.setSource', { path, source: chosen }, 'ui')

  return (
    <PropertySection title={t('skybox.source')} scId="skybox.source">
      <AssetField
        label={label}
        hint={HINT_LEFT(t('skybox.panoramaHint'))}
        scId="skybox.source"
        accepts={SKY_SOURCE_KINDS}
        files={files}
        value={source}
        onChange={place}
        create={[
          {
            label: t('skybox.newSource'),
            hint: t('skybox.newSourceHint'),
            icon: mdiImagePlusOutline,
            run: () =>
              void landMade(aimAt, 'image.create', { name: label, template: 'sky' }, place),
          },
        ]}
      />
    </PropertySection>
  )
})
